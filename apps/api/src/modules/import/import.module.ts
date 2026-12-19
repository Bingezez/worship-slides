import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import type { Prisma } from '@ws/db';
import {
  AudioResultZ,
  ImportAudioZ,
  ImportVideoZ,
  VideoResultZ,
  audioSource,
  BatchResultZ,
  CollectionResultZ,
  ImportBatchZ,
  ImportedSongZ,
  ImportFileZ,
  ImportPresentationZ,
  ImportTextZ,
  ImportUrlZ,
  PresentationZ,
  type AutoSave,
  type ImportBatch,
  type ImportJob,
  type ImportKind,
  type ImportStatus,
} from '@ws/shared';
import type { z } from 'zod';
import { fileUrl, type AuthContext } from '../../common/context';
import {
  ENV,
  PrismaService,
  QueueService,
  RedisService,
  STORAGE,
  type Env,
  type Storage,
} from '../../common/core.module';
import { Auth, EDITORS, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';

type JobId = { jobId: string };

@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly redis: RedisService,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async fromUrl(teamId: string, url: string, autoSave?: AutoSave): Promise<JobId> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException('Підтримуються лише посилання http і https');
    }
    await this.rateLimit(teamId);
    const job = await this.createJob(teamId, 'song', {
      url: parsed.toString(),
      autoSave: autoSave ?? null,
    });
    await this.queues.parseUrl.add('parse-url', { importJobId: job.id });
    return { jobId: job.id };
  }

  async fromText(teamId: string, text: string, autoSave?: AutoSave): Promise<JobId> {
    await this.rateLimit(teamId);
    const job = await this.createJob(teamId, 'song', { text, autoSave: autoSave ?? null });
    await this.queues.aiStructure.add('ai-structure', { importJobId: job.id, rawText: text });
    return { jobId: job.id };
  }

  /** Файл (.txt/.docx/.pdf) уже завантажено у сховище; текст із нього дістає worker. */
  async fromFile(
    teamId: string,
    key: string,
    fileName: string,
    autoSave?: AutoSave,
  ): Promise<JobId> {
    await this.assertUploaded(teamId, key);
    await this.rateLimit(teamId);
    const job = await this.createJob(teamId, 'song', {
      fileKey: key,
      fileName,
      autoSave: autoSave ?? null,
    });
    await this.queues.parseUrl.add('parse-file', { importJobId: job.id });
    return { jobId: job.id };
  }

  /** PPTX/PDF → PNG-сторінки для елемента сетліста. */
  async presentation(teamId: string, key: string, fileName: string): Promise<JobId> {
    await this.assertUploaded(teamId, key);
    const job = await this.createJob(teamId, 'presentation', { fileKey: key, fileName });
    await this.queues.importPresentation.add('import-presentation', { importJobId: job.id });
    return { jobId: job.id };
  }

  /**
   * Масовий імпорт пісень із добірки (плейлиста): без кроку рев'ю, одразу в бібліотеку.
   * Посилання беруться лише з результату завершеного завдання-добірки цієї команди.
   */
  async batch(teamId: string, input: ImportBatch): Promise<JobId> {
    const collection = await this.prisma.importJob.findFirst({
      where: { id: input.collectionJobId, teamId, kind: 'collection', status: 'done' },
    });
    const parsed = CollectionResultZ.safeParse(collection?.result);
    if (!parsed.success) throw new BadRequestException('Добірку не знайдено');
    const allowed = new Set(parsed.data.songs.map((s) => s.url));
    const urls = [...new Set(input.urls)].filter((u) => allowed.has(u));
    if (urls.length === 0) throw new BadRequestException('Виберіть хоча б одну пісню з добірки');

    await this.rateLimit(teamId); // масовий імпорт рахується як один; сайт захищає ліміт на домен
    const job = await this.createJob(teamId, 'batch', {
      urls,
      setlistName: input.setlistName,
      tags: input.tags,
      sourceUrl: parsed.data.sourceUrl,
    });
    await this.queues.importBatch.add('import-batch', { importJobId: job.id });
    return { jobId: job.id };
  }

  /** Аудіо з YouTube → медіатека. */
  async audio(teamId: string, url: string): Promise<JobId> {
    const source = audioSource(url);
    if (!source)
      throw new BadRequestException('Вставте посилання на YouTube або на пісню в Spotify');
    await this.rateLimit(teamId);
    const job = await this.createJob(teamId, 'audio', {
      url:
        source.kind === 'youtube'
          ? `https://www.youtube.com/watch?v=${source.id}`
          : `https://open.spotify.com/track/${source.id}`,
    });
    await this.queues.importAudio.add('import-audio', { importJobId: job.id });
    return { jobId: job.id };
  }

  /** Посилання або відео з медіатеки → циклічний фон. */
  async video(teamId: string, input: z.infer<typeof ImportVideoZ>): Promise<JobId> {
    if (input.mediaId) {
      const found = await this.prisma.media.count({
        where: { id: input.mediaId, teamId, type: 'VIDEO' },
      });
      if (!found) throw new BadRequestException('Відео не знайдено');
    }
    await this.rateLimit(teamId);
    const job = await this.createJob(teamId, 'video', {
      dark: input.dark,
      ...(input.mediaId ? { mediaId: input.mediaId } : { url: input.url! }),
    });
    await this.queues.importVideo.add('import-video', { importJobId: job.id });
    return { jobId: job.id };
  }

  async job(teamId: string, id: string): Promise<ImportJob> {
    const job = await this.prisma.importJob.findFirst({ where: { id, teamId } });
    if (!job) throw new NotFoundException('Завдання не знайдено');
    const kind = (
      ['song', 'presentation', 'collection', 'batch', 'bible', 'audio', 'video'] as const
    ).includes(job.kind as ImportKind)
      ? (job.kind as ImportKind)
      : 'song';

    let result: ImportJob['result'] = null;
    if (kind === 'batch' && job.result) {
      result = BatchResultZ.parse(job.result); // проміжний результат видно ще під час роботи
    } else if (job.status === 'done' && kind === 'song') {
      result = ImportedSongZ.parse(job.result);
    } else if (job.status === 'done' && kind === 'collection') {
      result = CollectionResultZ.parse(job.result);
    } else if (job.status === 'done' && kind === 'video') {
      result = VideoResultZ.parse(job.result);
    } else if (job.status === 'done' && kind === 'audio') {
      result = AudioResultZ.parse(job.result);
    } else if (job.status === 'done' && kind === 'presentation') {
      const presentation = PresentationZ.parse(job.result);
      result = { name: presentation.name, pages: presentation.pages.map(fileUrl) };
    }
    return {
      id: job.id,
      kind,
      status: job.status as ImportStatus,
      result,
      error: job.error,
      createdAt: job.createdAt.toISOString(),
    };
  }

  private createJob(teamId: string, kind: ImportKind, input: Prisma.InputJsonObject) {
    return this.prisma.importJob.create({ data: { teamId, kind, status: 'queued', input } });
  }

  private async assertUploaded(teamId: string, key: string): Promise<void> {
    const ok = key.startsWith(`uploads/${teamId}/`) && (await this.storage.stat(key));
    if (!ok) throw new BadRequestException('Файл не завантажено');
  }

  /** Обмеження: IMPORT_RATE_LIMIT_PER_HOUR імпортів на команду за годину (розділ 13.2). */
  private async rateLimit(teamId: string): Promise<void> {
    const bucket = Math.floor(Date.now() / 3_600_000);
    const key = `rl:import:${teamId}:${bucket}`;
    const count = await this.redis.client.incr(key);
    if (count === 1) await this.redis.client.expire(key, 3600);
    if (count > this.env.IMPORT_RATE_LIMIT_PER_HOUR) {
      throw new HttpException(
        `Забагато імпортів: не більше ${this.env.IMPORT_RATE_LIMIT_PER_HOUR} на годину. Спробуйте пізніше.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

@Roles(...EDITORS)
@Controller('import')
export class ImportController {
  constructor(private readonly imports: ImportService) {}

  @Post('url')
  url(@Auth() auth: AuthContext, @Body(new ZodPipe(ImportUrlZ)) body: z.infer<typeof ImportUrlZ>) {
    return this.imports.fromUrl(auth.teamId, body.url, body.autoSave);
  }

  @Post('text')
  text(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ImportTextZ)) body: z.infer<typeof ImportTextZ>,
  ) {
    return this.imports.fromText(auth.teamId, body.text, body.autoSave);
  }

  @Post('file')
  file(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ImportFileZ)) body: z.infer<typeof ImportFileZ>,
  ) {
    return this.imports.fromFile(auth.teamId, body.key, body.fileName, body.autoSave);
  }

  @Post('presentation')
  presentation(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ImportPresentationZ)) body: z.infer<typeof ImportPresentationZ>,
  ) {
    return this.imports.presentation(auth.teamId, body.key, body.fileName);
  }

  @Post('audio')
  audio(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ImportAudioZ)) body: z.infer<typeof ImportAudioZ>,
  ) {
    return this.imports.audio(auth.teamId, body.url);
  }

  @Post('video')
  video(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ImportVideoZ)) body: z.infer<typeof ImportVideoZ>,
  ) {
    return this.imports.video(auth.teamId, body);
  }

  @Post('batch')
  batch(@Auth() auth: AuthContext, @Body(new ZodPipe(ImportBatchZ)) body: ImportBatch) {
    return this.imports.batch(auth.teamId, body);
  }

  @Get('jobs/:id')
  job(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ImportJob> {
    return this.imports.job(auth.teamId, id);
  }
}

@Module({ controllers: [ImportController], providers: [ImportService] })
export class ImportModule {}
