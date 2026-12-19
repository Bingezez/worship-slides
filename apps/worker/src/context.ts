import { Queue } from 'bullmq';
import IORedis, { type Redis } from 'ioredis';
import { loadEnv, type Env } from '@ws/config';
import { getPrisma, type PrismaClient } from '@ws/db';
import { EVENTS_CHANNEL, QUEUES, type AiStructureJobData, type WorkerEvent } from '@ws/shared';
import { storageFromEnv, type Storage } from '@ws/storage';

export type Ctx = {
  env: Env;
  prisma: PrismaClient;
  /** Кеш, ліміти, pub/sub. */
  redis: Redis;
  /** З'єднання для BullMQ. */
  queueConnection: Redis;
  storage: Storage;
  aiStructureQueue: Queue<AiStructureJobData>;
  /** Подія для сокетів (API пересилає її в кімнату команди). */
  publish(event: WorkerEvent): Promise<void>;
  close(): Promise<void>;
};

export function createContext(): Ctx {
  const env = loadEnv();
  const redis = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const queueConnection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const prisma = getPrisma();
  const aiStructureQueue = new Queue<AiStructureJobData>(QUEUES.aiStructure, {
    connection: queueConnection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { age: 3600 },
      removeOnFail: { age: 86400 },
    },
  });

  return {
    env,
    prisma,
    redis,
    queueConnection,
    storage: storageFromEnv(env),
    aiStructureQueue,
    async publish(event) {
      await redis.publish(EVENTS_CHANNEL, JSON.stringify(event));
    },
    async close() {
      await aiStructureQueue.close();
      await Promise.allSettled([redis.quit(), queueConnection.quit(), prisma.$disconnect()]);
    },
  };
}

export const log = {
  info: (...args: unknown[]) => console.log(new Date().toISOString(), '[worker]', ...args),
  warn: (...args: unknown[]) => console.warn(new Date().toISOString(), '[worker]', ...args),
  error: (...args: unknown[]) => console.error(new Date().toISOString(), '[worker]', ...args),
};
