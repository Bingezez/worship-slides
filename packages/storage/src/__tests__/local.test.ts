import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertSafeKey,
  contentTypeFor,
  createStorage,
  StorageLimitError,
  type Storage,
} from '../index';

let dir: string;
let storage: Storage;

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'ws-storage-'));
  storage = createStorage({ driver: 'local', dir });
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('LocalStorage', () => {
  it('зберігає, читає, віддає розмір і видаляє', async () => {
    await storage.put('media/t1/a.txt', Buffer.from('привіт'));
    expect((await storage.get('media/t1/a.txt')).toString()).toBe('привіт');
    expect(await storage.stat('media/t1/a.txt')).toEqual({ size: 12 });
    await storage.delete('media/t1/a.txt');
    expect(await storage.stat('media/t1/a.txt')).toBeNull();
  });

  it('читає діапазон байтів', async () => {
    await storage.put('r.txt', Buffer.from('0123456789'));
    const stream = await storage.createReadStream('r.txt', { start: 2, end: 5 });
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('2345');
  });

  it('обриває завеликий файл і не лишає сміття', async () => {
    const big = Readable.from([Buffer.alloc(600), Buffer.alloc(600)]);
    await expect(storage.put('big.bin', big, { maxBytes: 1000 })).rejects.toBeInstanceOf(
      StorageLimitError,
    );
    expect(await storage.stat('big.bin')).toBeNull();
  });

  it('не дозволяє вийти за межі каталогу', async () => {
    await expect(storage.get('../etc/passwd')).rejects.toThrow();
    expect(() => assertSafeKey('a/../../b')).toThrow();
    expect(() => assertSafeKey('/abs')).toThrow();
    expect(() => assertSafeKey('a//b')).toThrow();
    expect(assertSafeKey('media/t1/abc-1.jpg')).toBe('media/t1/abc-1.jpg');
  });

  it('визначає content-type за розширенням', () => {
    expect(contentTypeFor('x/y.JPG')).toBe('image/jpeg');
    expect(contentTypeFor('x/y.unknown')).toBe('application/octet-stream');
  });
});
