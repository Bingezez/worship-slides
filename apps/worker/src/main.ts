import { Worker, type Processor } from 'bullmq';
import { QUEUES } from '@ws/shared';
import { TelegramBot } from './audio/telegram';
import { createAiClient } from './ai/client';
import { createContext, log } from './context';
import { processAiStructure } from './processors/ai-structure.processor';
import { processBibleInstall } from './processors/bible-install.processor';
import { processExportPdf } from './processors/export-pdf.processor';
import { processExportPptx } from './processors/export-pptx.processor';
import { processImportAudio } from './processors/import-audio.processor';
import { processImportVideo } from './processors/import-video.processor';
import { processImportBatch } from './processors/import-batch.processor';
import { processImportPresentation } from './processors/import-presentation.processor';
import { processParseUrl } from './processors/parse-url.processor';

const ctx = createContext();
const ai = createAiClient(ctx.env);

function start<T>(
  queue: string,
  concurrency: number,
  handler: (data: T) => Promise<void>,
): Worker<T> {
  const processor: Processor<T> = (job) => handler(job.data);
  const worker = new Worker<T>(queue, processor, { connection: ctx.queueConnection, concurrency });
  worker.on('failed', (job, err) => log.error(`${queue} job ${job?.id} failed:`, err));
  worker.on('error', (err) => log.error(`${queue} worker error:`, err));
  return worker;
}

const workers = [
  start(QUEUES.parseUrl, 2, (data: Parameters<typeof processParseUrl>[1]) =>
    processParseUrl(ctx, data),
  ),
  start(QUEUES.aiStructure, 2, (data: Parameters<typeof processAiStructure>[2]) =>
    processAiStructure(ctx, ai, data),
  ),
  start(QUEUES.exportPptx, 1, (data: Parameters<typeof processExportPptx>[1]) =>
    processExportPptx(ctx, data),
  ),
  start(QUEUES.exportPdf, 1, (data: Parameters<typeof processExportPdf>[1]) =>
    processExportPdf(ctx, data),
  ),
  start(QUEUES.importPresentation, 1, (data: Parameters<typeof processImportPresentation>[1]) =>
    processImportPresentation(ctx, data),
  ),
  start(QUEUES.importBatch, 1, (data: Parameters<typeof processImportBatch>[2]) =>
    processImportBatch(ctx, ai, data),
  ),
  start(QUEUES.importAudio, 1, (data: Parameters<typeof processImportAudio>[1]) =>
    processImportAudio(ctx, data),
  ),
  start(QUEUES.importVideo, 1, (data: Parameters<typeof processImportVideo>[1]) =>
    processImportVideo(ctx, data),
  ),
  start(QUEUES.bibleInstall, 1, (data: Parameters<typeof processBibleInstall>[1]) =>
    processBibleInstall(ctx, data),
  ),
];

const bot = ctx.env.TELEGRAM_BOT_TOKEN ? new TelegramBot(ctx, ctx.env.TELEGRAM_BOT_TOKEN) : null;
void bot?.start();

log.info(
  ai
    ? `Запущено. ШІ: ${ai.provider} / ${ai.model}`
    : 'Запущено. Ключ ШІ не задано (AI_API_KEY) — імпорт працює на евристичному парсері.',
);

let stopping = false;
async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info('Зупинка…');
  bot?.stop();
  await Promise.allSettled(workers.map((w) => w.close()));
  await ctx.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
