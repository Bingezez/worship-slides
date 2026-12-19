import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Prisma } from '@ws/db';
import { signToken, verifyToken } from '@ws/config';
import {
  youtubeId,
  youtubeStart,
  type YoutubeInfo,
  MediaCreateZ,
  MediaUpdateZ,
  type MediaUpdate,
  UPLOAD_RULES,
  UploadUrlRequestZ,
  type Media,
  type MediaCreate,
  type UploadKind,
  type UploadUrlRequest,
  type UploadUrlResponse,
} from '@ws/shared';
import { assertSafeKey, contentTypeFor, extensionForMime, StorageLimitError } from '@ws/storage';
import type { AuthContext } from '../../common/context';
import {
  ENV,
  PrismaService,
  STORAGE,
  TeamEvents,
  type Env,
  type Storage,
} from '../../common/core.module';
import { Auth, EDITORS, Public, Roles } from '../../common/decorators';
import { toMediaDto } from '../../common/mappers';
import { ZodPipe } from '../../common/zod.pipe';
import { matchesDeclaredMime } from './magic';
import { parseRange } from './range';

type UploadToken = { t: 'upload'; key: string; kind: UploadKind; mime: string };
export type FileToken = { t: 'file'; key: string; name?: string };

const UPLOAD_TTL_SECONDS = 15 * 60;
/** Таблиці, які можна переносити на новий сервер (у порядку залежностей). */
const RESTORE_MODELS = [
  'Team',
  'User',
  'Membership',
  'Media',
  'Theme',
  'Song',
  'Section',
  'ServiceProfile',
  'Setlist',
  'SetlistItem',
  'BibleTranslation',
  'BibleVerse',
  'TelegramChat',
] as const;
const VIDEO_EXTENSIONS = ['.mp4', '.webm'];
const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.wav', '.ogg'];

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TeamEvents,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Підписане посилання для завантаження (аналог presigned URL, працює для local і S3). */
  uploadUrl(teamId: string, input: UploadUrlRequest): UploadUrlResponse {
    const rules = UPLOAD_RULES[input.kind];
    const mime = input.mime.split(';')[0]!.trim().toLowerCase();
    const ext = extensionForMime(mime);
    if (!rules.mimes.includes(mime) || !ext) {
      throw new UnsupportedMediaTypeException('Цей тип файлу не підтримується');
    }
    if (input.size > rules.maxBytes) {
      throw new PayloadTooLargeException(
        `Файл завеликий: дозволено до ${Math.round(rules.maxBytes / 1024 / 1024)} МБ`,
      );
    }
    const folder = input.kind === 'presentation' || input.kind === 'import' ? 'uploads' : 'media';
    const key = `${folder}/${teamId}/${randomBytes(12).toString('hex')}${ext}`;
    const token = signToken<UploadToken>(
      this.env.AUTH_SECRET,
      { t: 'upload', key, kind: input.kind, mime },
      UPLOAD_TTL_SECONDS,
    );
    return { uploadUrl: `/api/v1/storage/upload?token=${encodeURIComponent(token)}`, key };
  }

  async receiveUpload(token: string | undefined, body: unknown): Promise<{ key: string }> {
    const payload = verifyToken<UploadToken>(this.env.AUTH_SECRET, token);
    if (!payload || payload.t !== 'upload') {
      throw new ForbiddenException('Посилання для завантаження недійсне або прострочене');
    }
    const source =
      body instanceof Readable || Buffer.isBuffer(body)
        ? body
        : typeof body === 'string'
          ? Buffer.from(body)
          : null;
    if (!source) throw new BadRequestException('Порожнє тіло запиту');

    try {
      await this.storage.put(payload.key, source, {
        contentType: payload.mime,
        maxBytes: UPLOAD_RULES[payload.kind].maxBytes,
      });
    } catch (err) {
      if (err instanceof StorageLimitError) throw new PayloadTooLargeException(err.message);
      throw err;
    }

    const head = await this.readHead(payload.key);
    if (!head || !matchesDeclaredMime(head, payload.mime)) {
      await this.storage.delete(payload.key);
      throw new UnsupportedMediaTypeException('Вміст файлу не відповідає його типу');
    }
    return { key: payload.key };
  }

  async list(teamId: string): Promise<Media[]> {
    const rows = await this.prisma.media.findMany({
      where: { teamId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toMediaDto);
  }

  async create(teamId: string, input: MediaCreate): Promise<Media> {
    const prefix = `media/${teamId}/`;
    const stat = input.key.startsWith(prefix) ? await this.storage.stat(input.key) : null;
    if (!stat) throw new BadRequestException('Файл не завантажено');
    const thumbKey = input.thumbKey ?? null;
    if (thumbKey && !(thumbKey.startsWith(prefix) && (await this.storage.stat(thumbKey)))) {
      throw new BadRequestException('Мініатюру не завантажено');
    }
    const isVideo = VIDEO_EXTENSIONS.some((ext) => input.key.endsWith(ext));
    const isAudio = AUDIO_EXTENSIONS.some((ext) => input.key.endsWith(ext));
    const media = await this.prisma.media.create({
      data: {
        teamId,
        type: isAudio ? 'AUDIO' : isVideo ? 'VIDEO' : 'IMAGE',
        name: input.name,
        key: input.key,
        thumbKey,
        mime: contentTypeFor(input.key),
        size: stat.size,
        width: input.width ?? null,
        height: input.height ?? null,
        isLogo: !isAudio && !isVideo && (input.isLogo ?? false),
        duration: isAudio ? (input.duration ?? null) : null,
        peaks: isAudio && input.peaks ? input.peaks : undefined,
      },
    });
    return toMediaDto(media);
  }

  async rename(teamId: string, id: string, input: MediaUpdate): Promise<Media> {
    const found = await this.prisma.media.findFirst({ where: { id, teamId } });
    if (!found) throw new NotFoundException('Файл не знайдено');
    const media = await this.prisma.media.update({
      where: { id },
      data: { name: input.name, isLogo: found.type === 'IMAGE' ? input.isLogo : undefined },
    });
    this.events.contentChanged(teamId);
    return toMediaDto(media);
  }

  async remove(teamId: string, id: string): Promise<void> {
    const media = await this.prisma.media.findFirst({ where: { id, teamId } });
    if (!media) throw new NotFoundException('Файл не знайдено');
    await this.prisma.media.delete({ where: { id } });
    // Якщо картинка стояла серед стартових слайдів — прибираємо її звідти.
    const team = await this.prisma.team.findUnique({ where: { id: teamId } });
    if (team?.startSlideMediaIds.includes(id)) {
      await this.prisma.team.update({
        where: { id: teamId },
        data: { startSlideMediaIds: team.startSlideMediaIds.filter((m) => m !== id) },
      });
    }
    await Promise.allSettled(
      [media.key, media.thumbKey]
        .filter((k): k is string => Boolean(k))
        .map((k) => this.storage.delete(k)),
    );
    this.events.contentChanged(teamId);
  }

  /** Підписане посилання на приватний файл (експорт), чинне ttlSeconds. */
  signedFileUrl(key: string, name: string, ttlSeconds: number): string {
    const token = signToken<FileToken>(this.env.AUTH_SECRET, { t: 'file', key, name }, ttlSeconds);
    return `/api/v1/files/${key}?token=${encodeURIComponent(token)}`;
  }

  private async readHead(key: string): Promise<Buffer | null> {
    const stat = await this.storage.stat(key);
    if (!stat || stat.size === 0) return null;
    const stream = await this.storage.createReadStream(key, {
      start: 0,
      end: Math.min(stat.size, 512) - 1,
    });
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }
}

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<Media[]> {
    return this.media.list(auth.teamId);
  }

  /** Назва відео YouTube за посиланням — для показу без скачування. */
  @Roles(...EDITORS)
  @Get('youtube')
  async youtube(@Query('url') url = ''): Promise<YoutubeInfo> {
    const id = youtubeId(url);
    if (!id) throw new BadRequestException('Вставте посилання на відео YouTube');
    let title = 'Відео з YouTube';
    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (res.status === 401 || res.status === 403)
        throw new BadRequestException('Автор заборонив показувати це відео на інших сайтах');
      if (res.status === 404) throw new BadRequestException('Такого відео на YouTube немає');
      if (res.ok) title = String(((await res.json()) as { title?: string }).title ?? title);
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      // YouTube не відповів — додаємо без назви
    }
    return { id, start: youtubeStart(url), title: title.slice(0, 200) };
  }

  @Roles(...EDITORS)
  @Post('upload-url')
  @HttpCode(200)
  uploadUrl(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(UploadUrlRequestZ)) body: UploadUrlRequest,
  ): UploadUrlResponse {
    return this.media.uploadUrl(auth.teamId, body);
  }

  @Roles(...EDITORS)
  @Post()
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(MediaCreateZ)) body: MediaCreate,
  ): Promise<Media> {
    return this.media.create(auth.teamId, body);
  }

  @Roles(...EDITORS)
  @Patch(':id')
  rename(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(MediaUpdateZ)) body: MediaUpdate,
  ): Promise<Media> {
    return this.media.rename(auth.teamId, id, body);
  }

  @Roles(...EDITORS)
  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.media.remove(auth.teamId, id);
  }
}

/** Завантаження за підписаним посиланням і віддача файлів зі сховища. */
@Controller()
export class StorageController {
  constructor(
    private readonly media: MediaService,
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @Put('storage/upload')
  upload(
    @Query('token') token: string | undefined,
    @Req() req: FastifyRequest,
  ): Promise<{ key: string }> {
    return this.media.receiveUpload(token, req.body);
  }

  /** Ключ перенесення: працює лише поки задано RESTORE_TOKEN (після перенесення змінну прибирають). */
  private assertRestore(req: FastifyRequest): void {
    const expected = this.env.RESTORE_TOKEN;
    const given = req.headers['x-restore-token'];
    const digest = (v: string) => createHash('sha256').update(v).digest();
    if (
      !expected ||
      expected.length < 32 ||
      typeof given !== 'string' ||
      !timingSafeEqual(digest(given), digest(expected))
    )
      throw new NotFoundException();
  }

  /**
   * Перенесення даних на новий сервер: рядки таблиць як є (з тими самими id).
   * Команду можна створити лише в порожній базі.
   */
  @Public()
  @Post('storage/restore-data')
  @HttpCode(200)
  async restoreData(
    @Req() req: FastifyRequest,
    @Body() body: { op?: string; model?: string; rows?: Array<Record<string, unknown>> },
  ): Promise<{ count: number }> {
    this.assertRestore(req);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const model = RESTORE_MODELS.find((m) => m === body.model);
    if (!model) throw new BadRequestException('Невідома таблиця');
    if (model === 'Team' && body.op !== 'update' && (await this.prisma.team.count()) > 0)
      throw new BadRequestException('База не порожня');
    const jsonFields = Prisma.dmmf.datamodel.models
      .find((m) => m.name === model)!
      .fields.filter((f) => f.type === 'Json')
      .map((f) => f.name);
    const data = rows.map((row) => {
      const fixed = { ...row };
      for (const field of jsonFields) if (fixed[field] === null) fixed[field] = Prisma.DbNull;
      return fixed;
    });
    const name = (model[0]!.toLowerCase() + model.slice(1)) as 'team';
    if (body.op === 'update') {
      // другий прохід для команди: посилання на тему й логотип, коли вони вже є
      for (const row of data) {
        const { id, ...rest } = row as { id: string };
        await this.prisma.team.update({ where: { id }, data: rest });
      }
      return { count: data.length };
    }
    const result = await (
      this.prisma[name] as unknown as {
        createMany(args: { data: unknown[]; skipDuplicates: boolean }): Promise<{ count: number }>;
      }
    ).createMany({ data, skipDuplicates: true });
    return { count: result.count };
  }

  /**
   * Перенесення файлів на новий сервер: кладе файл рівно за вказаним ключем.
   * Працює лише поки задано RESTORE_TOKEN; після перенесення змінну прибирають.
   */
  @Public()
  @Put('storage/restore/*')
  async restore(@Req() req: FastifyRequest): Promise<{ stored: boolean }> {
    this.assertRestore(req);
    const key = (req.params as Record<string, string>)['*'] ?? '';
    try {
      assertSafeKey(key);
    } catch {
      throw new BadRequestException('Некоректний ключ');
    }
    if (!key.startsWith('media/') && !key.startsWith('presentations/'))
      throw new BadRequestException('Некоректний ключ');
    if (await this.storage.stat(key)) return { stored: false };
    if (!(req.body instanceof Readable)) throw new BadRequestException('Порожнє тіло запиту');
    await this.storage.put(key, req.body, {
      contentType: contentTypeFor(key),
      maxBytes: 250 * 1024 * 1024,
    });
    return { stored: true };
  }

  @Public()
  @Get('files/*')
  async file(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const key = (req.params as Record<string, string>)['*'] ?? '';
    const query = req.query as { token?: string };
    try {
      assertSafeKey(key);
    } catch {
      throw new NotFoundException();
    }

    // media/ і presentations/ — публічні за невгадуваним ключем; решта — лише за підписаним посиланням.
    let downloadName: string | undefined;
    if (!key.startsWith('media/') && !key.startsWith('presentations/')) {
      const payload = verifyToken<FileToken>(this.env.AUTH_SECRET, query.token);
      if (!payload || payload.t !== 'file' || payload.key !== key) throw new NotFoundException();
      downloadName = payload.name;
    }

    const stat = await this.storage.stat(key);
    if (!stat) throw new NotFoundException();

    const range = parseRange(req.headers.range, stat.size);
    if (range === 'invalid') {
      void reply.status(416).header('Content-Range', `bytes */${stat.size}`).send();
      return;
    }

    void reply
      .header('Content-Type', contentTypeFor(key))
      .header('Accept-Ranges', 'bytes')
      .header(
        'Cache-Control',
        downloadName ? 'private, no-store' : 'public, max-age=31536000, immutable',
      );
    if (downloadName) {
      void reply.header(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
      );
    }

    if (range) {
      void reply
        .status(206)
        .header('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`)
        .header('Content-Length', range.end - range.start + 1);
      return reply.send(await this.storage.createReadStream(key, range));
    }
    void reply.header('Content-Length', stat.size);
    return reply.send(await this.storage.createReadStream(key));
  }
}

@Module({
  controllers: [MediaController, StorageController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
