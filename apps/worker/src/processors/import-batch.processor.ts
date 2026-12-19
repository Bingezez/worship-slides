// import-batch: масовий імпорт пісень за переліком посилань (плейлист) — одразу в бібліотеку,
// без кроку рев'ю; за бажанням створюється сетліст. Запити до сайту йдуть по черзі з паузою
// (SCRAPER_RATE_LIMIT_MS на домен), тому 30 пісень займають ≈ 1,5 хв.
import type { BatchResult, ImportBatchJobData } from '@ws/shared';
import type { AiClient } from '../ai/client';
import { log, type Ctx } from '../context';
import { userMessage } from '../errors';
import { scrapeUrl } from '../scrapers/scrape';
import { structureText } from './ai-structure.processor';
import { importFailed, importProgress } from './jobs';
import { saveImportedSong } from './save-song';

type Input = {
  urls: string[];
  setlistName: string | null;
  tags: string[];
  sourceUrl: string | null;
};

export async function processImportBatch(
  ctx: Ctx,
  ai: AiClient | null,
  data: ImportBatchJobData,
): Promise<void> {
  const job = await ctx.prisma.importJob.findUnique({ where: { id: data.importJobId } });
  if (!job) return;
  const input = job.input as Input;
  const items: BatchResult['items'] = [];

  try {
    await importProgress(ctx, job, 'fetching');
    for (const [index, url] of input.urls.entries()) {
      // Пісня з цим посиланням уже є в бібліотеці — не дублюємо.
      const existing = await ctx.prisma.song.findFirst({
        where: { teamId: job.teamId, sourceUrl: url },
      });
      if (existing) {
        items.push({
          url,
          title: existing.title,
          status: 'exists',
          songId: existing.id,
          error: null,
          warnings: [],
          usedAi: false,
        });
      } else {
        try {
          const page = await scrapeUrl(ctx, url);
          if (page.kind === 'collection')
            throw new Error('Посилання веде на добірку, а не на пісню');
          const song = await structureText(
            ctx,
            ai,
            job.teamId,
            page.rawText,
            {
              title: page.title,
              author: page.author,
              key: page.key,
              tempo: page.tempo,
              videoUrl: page.videoUrl,
            },
            url,
          );
          const songId = await saveImportedSong(ctx.prisma, job.teamId, song, input.tags);
          items.push({
            url,
            title: song.title,
            status: 'done',
            songId,
            error: null,
            warnings: song.warnings,
            usedAi: song.usedAi,
          });
        } catch (err) {
          log.warn(`batch ${job.id}: ${url}: ${String(err)}`);
          items.push({
            url,
            title: url,
            status: 'failed',
            songId: null,
            error: userMessage(err, 'Не вдалося імпортувати пісню'),
            warnings: [],
            usedAi: false,
          });
        }
      }
      await ctx.prisma.importJob.update({
        where: { id: job.id },
        data: { result: { kind: 'batch', setlistId: null, items } },
      });
      await ctx.publish({
        teamId: job.teamId,
        event: 'import:progress',
        payload: {
          jobId: job.id,
          kind: 'batch',
          status: 'ai',
          progress: { done: index + 1, total: input.urls.length },
        },
      });
    }

    let setlistId: string | null = null;
    const songIds = items.flatMap((i) => (i.songId ? [i.songId] : []));
    if (input.setlistName && songIds.length > 0) {
      const setlist = await ctx.prisma.setlist.create({
        data: {
          teamId: job.teamId,
          name: input.setlistName,
          date: new Date(),
          items: {
            create: songIds.map((songId, position) => ({ position, type: 'SONG', songId })),
          },
        },
      });
      setlistId = setlist.id;
    }

    const result: BatchResult = { kind: 'batch', setlistId, items };
    await ctx.prisma.importJob.update({ where: { id: job.id }, data: { result } });
    await importProgress(ctx, job, 'done');
  } catch (err) {
    await importFailed(ctx, job, err, 'Не вдалося виконати масовий імпорт');
  }
}
