import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat as fsStat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';

export type StorageConfig =
  | { driver: 'local'; dir: string }
  | {
      driver: 's3';
      endpoint?: string;
      region: string;
      bucket: string;
      accessKey?: string;
      secretKey?: string;
    };

export type PutOptions = { contentType?: string; maxBytes?: number };
export type ByteRange = { start: number; end: number };
export type ObjectStat = { size: number };

export class StorageLimitError extends Error {
  constructor(maxBytes: number) {
    super(`Файл перевищує дозволений розмір (${Math.round(maxBytes / 1024 / 1024)} МБ)`);
    this.name = 'StorageLimitError';
  }
}

export interface Storage {
  put(key: string, body: Buffer | Readable, opts?: PutOptions): Promise<void>;
  get(key: string): Promise<Buffer>;
  stat(key: string): Promise<ObjectStat | null>;
  createReadStream(key: string, range?: ByteRange): Promise<Readable>;
  delete(key: string): Promise<void>;
}

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
  'audio/ogg': '.ogg',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
};

export function contentTypeFor(key: string): string {
  return MIME_BY_EXT[path.extname(key).toLowerCase()] ?? 'application/octet-stream';
}

export function extensionForMime(mime: string): string | null {
  return EXT_BY_MIME[mime.split(';')[0]!.trim().toLowerCase()] ?? null;
}

/** Ключ об'єкта: лише безпечні сегменти, без виходу за межі сховища. */
export function assertSafeKey(key: string): string {
  const ok =
    key.length > 0 &&
    key.length <= 512 &&
    !key.startsWith('/') &&
    key.split('/').every((seg) => /^[A-Za-z0-9._-]+$/.test(seg) && seg !== '.' && seg !== '..');
  if (!ok) throw new Error(`Некоректний ключ об'єкта: ${key}`);
  return key;
}

function limiter(maxBytes: number | undefined): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      seen += chunk.length;
      if (maxBytes !== undefined && seen > maxBytes) done(new StorageLimitError(maxBytes));
      else done(null, chunk);
    },
  });
}

function toStream(body: Buffer | Readable): Readable {
  return Buffer.isBuffer(body) ? Readable.from([body]) : body;
}

class LocalStorage implements Storage {
  constructor(private readonly dir: string) {}

  private file(key: string): string {
    return path.join(this.dir, assertSafeKey(key));
  }

  async put(key: string, body: Buffer | Readable, opts: PutOptions = {}): Promise<void> {
    const file = this.file(key);
    await mkdir(path.dirname(file), { recursive: true });
    try {
      await pipeline(toStream(body), limiter(opts.maxBytes), createWriteStream(file));
    } catch (err) {
      await rm(file, { force: true });
      throw err;
    }
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.file(key));
  }

  async stat(key: string): Promise<ObjectStat | null> {
    try {
      const s = await fsStat(this.file(key));
      return s.isFile() ? { size: s.size } : null;
    } catch {
      return null;
    }
  }

  async createReadStream(key: string, range?: ByteRange): Promise<Readable> {
    return createReadStream(this.file(key), range);
  }

  async delete(key: string): Promise<void> {
    await rm(this.file(key), { force: true });
  }
}

class S3Storage implements Storage {
  private readonly client: S3Client;
  private bucketReady: Promise<void> | undefined;

  constructor(private readonly cfg: Extract<StorageConfig, { driver: 's3' }>) {
    this.client = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: Boolean(cfg.endpoint), // потрібно для MinIO
      credentials:
        cfg.accessKey && cfg.secretKey
          ? { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey }
          : undefined,
    });
  }

  private ensureBucket(): Promise<void> {
    this.bucketReady ??= (async () => {
      try {
        await this.client.send(new HeadBucketCommand({ Bucket: this.cfg.bucket }));
      } catch {
        await this.client.send(new CreateBucketCommand({ Bucket: this.cfg.bucket }));
      }
    })();
    return this.bucketReady;
  }

  async put(key: string, body: Buffer | Readable, opts: PutOptions = {}): Promise<void> {
    await this.ensureBucket();
    const stream = toStream(body).pipe(limiter(opts.maxBytes));
    const upload = new Upload({
      client: this.client,
      params: {
        Bucket: this.cfg.bucket,
        Key: assertSafeKey(key),
        Body: stream,
        ContentType: opts.contentType ?? contentTypeFor(key),
      },
    });
    stream.on('error', () => void upload.abort());
    try {
      await upload.done();
    } catch (err) {
      await this.delete(key).catch(() => undefined);
      throw err;
    }
  }

  async get(key: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.cfg.bucket, Key: assertSafeKey(key) }),
    );
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async stat(key: string): Promise<ObjectStat | null> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.cfg.bucket, Key: assertSafeKey(key) }),
      );
      return { size: res.ContentLength ?? 0 };
    } catch {
      return null;
    }
  }

  async createReadStream(key: string, range?: ByteRange): Promise<Readable> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.cfg.bucket,
        Key: assertSafeKey(key),
        Range: range ? `bytes=${range.start}-${range.end}` : undefined,
      }),
    );
    return res.Body as Readable;
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: assertSafeKey(key) }),
    );
  }
}

export function createStorage(cfg: StorageConfig): Storage {
  return cfg.driver === 's3' ? new S3Storage(cfg) : new LocalStorage(cfg.dir);
}

/** Зручний конструктор зі змінних оточення (@ws/config). */
export function storageFromEnv(env: {
  STORAGE_DRIVER: 'local' | 's3';
  STORAGE_LOCAL_DIR: string;
  S3_ENDPOINT?: string;
  S3_REGION: string;
  S3_BUCKET: string;
  S3_ACCESS_KEY?: string;
  S3_SECRET_KEY?: string;
}): Storage {
  return env.STORAGE_DRIVER === 's3'
    ? createStorage({
        driver: 's3',
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        bucket: env.S3_BUCKET,
        accessKey: env.S3_ACCESS_KEY,
        secretKey: env.S3_SECRET_KEY,
      })
    : createStorage({ driver: 'local', dir: env.STORAGE_LOCAL_DIR });
}
