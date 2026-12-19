// Встановлення перекладу Біблії: повний дамп JSON із bolls.life → таблиця BibleVerse.
// Переклад спільний для всіх команд; під час служіння інтернет уже не потрібен.
import { BIBLE_CATALOG, type BibleInstallJobData } from '@ws/shared';
import { log, type Ctx } from '../context';
import { UserError } from '../errors';
import { importFailed, importProgress } from './jobs';

const SOURCE = (id: string) => `https://bolls.life/static/translations/${id}.json`;
const CHUNK = 2000;

type Row = { book: number; chapter: number; verse: number; text: string };

/** Прибирає HTML-розмітку дампу (<br>, <i>, виноски) і зайві пробіли. */
export function cleanVerse(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function processBibleInstall(ctx: Ctx, data: BibleInstallJobData): Promise<void> {
  const job = await ctx.prisma.importJob.findUnique({ where: { id: data.importJobId } });
  if (!job) return;
  const { translation } = job.input as { translation: string };
  const entry = BIBLE_CATALOG.find((t) => t.id === translation);
  try {
    if (!entry) throw new UserError('Невідомий переклад');
    await importProgress(ctx, job, 'fetching');
    const response = await fetch(SOURCE(entry.id), {
      headers: { 'user-agent': 'WorshipSlides (bible install)' },
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) throw new UserError(`Джерело відповіло ${response.status}`);
    const raw = (await response.json()) as Array<Partial<Row>>;
    const rows: Row[] = raw
      .filter(
        (r): r is Row =>
          typeof r.book === 'number' &&
          typeof r.chapter === 'number' &&
          typeof r.verse === 'number' &&
          typeof r.text === 'string',
      )
      .map((r) => ({ book: r.book, chapter: r.chapter, verse: r.verse, text: cleanVerse(r.text) }))
      .filter((r) => r.text.length > 0 && r.book >= 1 && r.book <= 66);
    if (rows.length < 1000) throw new UserError('Дамп перекладу порожній або пошкоджений');

    await importProgress(ctx, job, 'cleaning');
    await ctx.prisma.$transaction(
      async (tx) => {
        await tx.bibleTranslation.upsert({
          where: { id: entry.id },
          create: { id: entry.id, name: entry.name, language: entry.language, verses: 0 },
          update: { name: entry.name, language: entry.language, verses: 0 },
        });
        await tx.bibleVerse.deleteMany({ where: { translation: entry.id } });
        for (let i = 0; i < rows.length; i += CHUNK) {
          await tx.bibleVerse.createMany({
            data: rows.slice(i, i + CHUNK).map((r) => ({ ...r, translation: entry.id })),
            skipDuplicates: true,
          });
        }
        await tx.bibleTranslation.update({
          where: { id: entry.id },
          data: { verses: rows.length, installedAt: new Date() },
        });
      },
      { timeout: 120_000 },
    );
    await ctx.prisma.importJob.update({
      where: { id: job.id },
      data: { result: { translation: entry.id, verses: rows.length } },
    });
    await importProgress(ctx, job, 'done');
    log.info(`bible ${entry.id}: ${rows.length} verses installed`);
  } catch (err) {
    await importFailed(ctx, job, err, 'Не вдалося встановити переклад');
  }
}
