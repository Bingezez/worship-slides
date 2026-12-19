import type { ExportJobData } from '@ws/shared';
import { contentTypeFor } from '@ws/storage';
import { log, type Ctx } from '../context';
import { userMessage } from '../errors';
import { buildPptx, type ImageLoader } from '../export/pptx';
import { downloadName, exportProgress, exportTarget, fetchDeck, printToken } from './jobs';

const FILES_PREFIX = '/api/v1/files/';

/** Картинки беремо напряму зі сховища: URL деки → ключ об'єкта. */
function storageLoader(ctx: Ctx): ImageLoader {
  return async (url) => {
    const path = url.split('?')[0]!;
    if (!path.startsWith(FILES_PREFIX)) return null;
    const key = path.slice(FILES_PREFIX.length);
    return { data: await ctx.storage.get(key), mime: contentTypeFor(key).split(';')[0]! };
  };
}

export async function processExportPptx(ctx: Ctx, data: ExportJobData): Promise<void> {
  const job = await ctx.prisma.exportJob.findUnique({ where: { id: data.exportJobId } });
  if (!job) return;
  try {
    await exportProgress(ctx, job, 'rendering');
    const deck = await fetchDeck(ctx, printToken(ctx, job.teamId, exportTarget(job)));
    const buffer = await buildPptx(deck, storageLoader(ctx));

    const fileKey = `exports/${job.teamId}/${job.id}.pptx`;
    await ctx.storage.put(fileKey, buffer);
    await exportProgress(ctx, job, 'done', { fileKey, fileName: downloadName(deck.name, 'pptx') });
  } catch (err) {
    log.error(`export ${job.id} failed:`, err);
    await exportProgress(ctx, job, 'failed', {
      error: userMessage(err, 'Не вдалося створити PPTX'),
    });
  }
}
