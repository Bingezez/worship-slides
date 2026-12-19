import {
  Global,
  Injectable,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import IORedis, { type Redis } from 'ioredis';
import { isAiConfigured, loadEnv, type Env } from '@ws/config';
import { PrismaClient } from '@ws/db';
import {
  QUEUES,
  type AiStructureJobData,
  type ExportJobData,
  type BibleInstallJobData,
  type ImportAudioJobData,
  type ImportVideoJobData,
  type ImportBatchJobData,
  type ImportPresentationJobData,
  type ParseUrlJobData,
} from '@ws/shared';
import { storageFromEnv, type Storage } from '@ws/storage';

export const ENV = Symbol('ENV');
export const STORAGE = Symbol('STORAGE');

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  /** Основне з'єднання: стан показу, ліміти. */
  readonly client: Redis;
  /** Окреме з'єднання для черг BullMQ. */
  readonly queueConnection: Redis;
  private readonly subscribers: Redis[] = [];
  private readonly url: string;

  constructor() {
    this.url = loadEnv().REDIS_URL;
    this.client = new IORedis(this.url, { maxRetriesPerRequest: null });
    this.queueConnection = new IORedis(this.url, { maxRetriesPerRequest: null });
  }

  /** Нове з'єднання в режимі підписки (pub/sub). */
  subscriber(): Redis {
    const sub = new IORedis(this.url, { maxRetriesPerRequest: null });
    this.subscribers.push(sub);
    return sub;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(
      [this.client, this.queueConnection, ...this.subscribers].map((c) => c.quit()),
    );
  }
}

const JOB_OPTIONS = {
  attempts: 1,
  removeOnComplete: { age: 3600, count: 200 },
  removeOnFail: { age: 24 * 3600, count: 200 },
};

@Injectable()
export class QueueService implements OnModuleDestroy {
  readonly parseUrl: Queue<ParseUrlJobData>;
  readonly aiStructure: Queue<AiStructureJobData>;
  readonly exportPptx: Queue<ExportJobData>;
  readonly exportPdf: Queue<ExportJobData>;
  readonly importPresentation: Queue<ImportPresentationJobData>;
  readonly importBatch: Queue<ImportBatchJobData>;
  readonly importVideo: Queue<ImportVideoJobData>;
  readonly importAudio: Queue<ImportAudioJobData>;
  readonly bibleInstall: Queue<BibleInstallJobData>;

  constructor(redis: RedisService) {
    const opts = { connection: redis.queueConnection, defaultJobOptions: JOB_OPTIONS };
    this.parseUrl = new Queue(QUEUES.parseUrl, opts);
    this.aiStructure = new Queue(QUEUES.aiStructure, opts);
    this.exportPptx = new Queue(QUEUES.exportPptx, opts);
    this.exportPdf = new Queue(QUEUES.exportPdf, opts);
    this.importPresentation = new Queue(QUEUES.importPresentation, opts);
    this.importBatch = new Queue(QUEUES.importBatch, opts);
    this.importVideo = new Queue(QUEUES.importVideo, opts);
    this.importAudio = new Queue(QUEUES.importAudio, opts);
    this.bibleInstall = new Queue(QUEUES.bibleInstall, opts);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(
      [
        this.parseUrl,
        this.aiStructure,
        this.exportPptx,
        this.exportPdf,
        this.bibleInstall,
        this.importPresentation,
        this.importBatch,
        this.importAudio,
        this.importVideo,
      ].map((q) => q.close()),
    );
  }
}

type Listener = (teamId: string) => void;

/** Сповіщення «вміст команди змінився» — щоб оновити деку в кімнаті показу. */
@Injectable()
export class TeamEvents {
  private readonly listeners = new Set<Listener>();

  onContentChanged(listener: Listener): void {
    this.listeners.add(listener);
  }

  contentChanged(teamId: string): void {
    for (const listener of this.listeners) listener(teamId);
  }
}

@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: (): Env => loadEnv() },
    { provide: STORAGE, useFactory: (): Storage => storageFromEnv(loadEnv()) },
    PrismaService,
    RedisService,
    QueueService,
    TeamEvents,
  ],
  exports: [ENV, STORAGE, PrismaService, RedisService, QueueService, TeamEvents],
})
export class CoreModule {}

export { isAiConfigured };
export type { Env, Storage };
