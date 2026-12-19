// parse-url: URL або файл → сирий текст → черга ai-structure.
// Якщо посилання веде на добірку (плейлист), завдання завершується переліком пісень.
import type { CollectionResult, ParseUrlJobData } from '@ws/shared';
import type { Ctx } from '../context';
import { scrapeUrl } from '../scrapers/scrape';
import { extractFile } from '../text/extract-file';
import { importFailed, importProgress } from './jobs';

type Input = { url?: string; fileKey?: string; fileName?: string };

export async function processParseUrl(ctx: Ctx, data: ParseUrlJobData): Promise<void> {
  const job = await ctx.prisma.importJob.findUnique({ where: { id: data.importJobId } });
  if (!job) return;
  try {
    await importProgress(ctx, job, 'fetching');
    const input = job.input as Input;

    if (input.url) {
      const page = await scrapeUrl(ctx, input.url);
      if (page.kind === 'collection') {
        const result: CollectionResult = {
          kind: 'collection',
          name: page.name,
          sourceUrl: page.sourceUrl,
          songs: page.songs,
        };
        await ctx.prisma.importJob.update({
          where: { id: job.id },
          data: { kind: 'collection', result },
        });
        await importProgress(ctx, { ...job, kind: 'collection' }, 'done');
        return;
      }
      await ctx.aiStructureQueue.add('ai-structure', {
        importJobId: job.id,
        rawText: page.rawText,
        hints: {
          title: page.title,
          author: page.author,
          key: page.key,
          tempo: page.tempo,
          videoUrl: page.videoUrl,
        },
        sourceUrl: input.url,
      });
    } else if (input.fileKey) {
      const buffer = await ctx.storage.get(input.fileKey);
      const file = await extractFile(buffer, input.fileName ?? input.fileKey);
      await ctx.storage.delete(input.fileKey).catch(() => undefined);
      await ctx.aiStructureQueue.add('ai-structure', {
        importJobId: job.id,
        rawText: file.text,
        hints: file.title ? { title: file.title } : undefined,
      });
    } else {
      throw new Error('Порожнє завдання імпорту');
    }
  } catch (err) {
    await importFailed(
      ctx,
      job,
      err,
      'Не вдалося завантажити сторінку. Спробуйте вставити текст вручну.',
    );
  }
}
