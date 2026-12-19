// ai-structure: pre-clean → ШІ (або евристика) → розбиття на слайди → результат для рев'ю.
import { DEFAULT_THEME, type AiStructureJobData, type ImportedSong } from '@ws/shared';
import { splitSection, type SplitOptions } from '@ws/slide-engine';
import type { AiClient } from '../ai/client';
import { aiSplitSections } from '../ai/split';
import { structureSong, type Cache } from '../ai/structure';
import { log, type Ctx } from '../context';
import { UserError } from '../errors';
import { extractChords } from '../text/chords';
import { preClean } from '../text/preclean';
import { saveImportedSong } from './save-song';
import { importFailed, importProgress } from './jobs';

function redisCache(ctx: Ctx): Cache {
  return {
    get: (key) => ctx.redis.get(key),
    set: async (key, value, ttl) => void (await ctx.redis.set(key, value, 'EX', ttl)),
  };
}

/** maxLines / maxChars теми команди за замовчуванням. */
async function teamSplitOptions(ctx: Ctx, teamId: string): Promise<SplitOptions> {
  const team = await ctx.prisma.team.findUnique({
    where: { id: teamId },
    include: { defaultTheme: true },
  });
  return {
    maxLines: team?.defaultTheme?.maxLines ?? DEFAULT_THEME.maxLines,
    maxChars: team?.defaultTheme?.maxChars ?? DEFAULT_THEME.maxChars,
  };
}

/** Обрізає текст по межі рядка, не довше за limit символів. */
export function truncateAtLine(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.lastIndexOf('\n', limit);
  return text.slice(0, cut > limit / 2 ? cut : limit).trimEnd();
}

/** Очищений текст → ImportedSong (ШІ або евристика, розбиття на слайди). Спільне для одиночного й масового імпорту. */
export async function structureText(
  ctx: Ctx,
  ai: AiClient | null,
  teamId: string,
  rawText: string,
  hints: AiStructureJobData['hints'],
  sourceUrl: string | null,
): Promise<ImportedSong> {
  const cleaned = preClean(rawText);
  if (cleaned.replace(/\s/g, '').length < 20) {
    throw new UserError('Не знайдено тексту пісні. Перевірте джерело або вставте текст вручну.');
  }
  const extraWarnings: string[] = [];
  const text = truncateAtLine(cleaned, ctx.env.IMPORT_MAX_CHARS);
  if (text.length < cleaned.length) {
    extraWarnings.push(
      `Текст задовгий: оброблено перші ${text.length} із ${cleaned.length} символів. Перевірте, чи пісня повна.`,
    );
  }

  const { song, usedAi } = await structureSong(
    { ai, cache: redisCache(ctx), warn: (m) => log.warn(m) },
    text,
    hints ?? {},
  );

  const split = await teamSplitOptions(ctx, teamId);
  const long = song.sections.filter((s) => s.lines.some((l) => l.length > split.maxChars));
  const aiSlides =
    usedAi && ai && long.length > 0
      ? await aiSplitSections(ai, long, split)
      : new Map<string, string[][]>();

  return {
    ...song,
    warnings: [...extraWarnings, ...song.warnings],
    sections: song.sections.map((s) => ({
      ...s,
      slides: aiSlides.get(s.code) ?? splitSection(s.lines, split),
    })),
    sourceUrl,
    usedAi,
    chords: extractChords(rawText),
  };
}

export async function processAiStructure(
  ctx: Ctx,
  ai: AiClient | null,
  data: AiStructureJobData,
): Promise<void> {
  const job = await ctx.prisma.importJob.findUnique({ where: { id: data.importJobId } });
  if (!job) return;
  try {
    await importProgress(ctx, job, 'cleaning');
    // Статус «ai» показує крок розмітки навіть для евристики — етап той самий.
    let result = await structureText(
      ctx,
      ai,
      job.teamId,
      data.rawText,
      data.hints,
      data.sourceUrl ?? null,
    );
    await importProgress(ctx, job, 'ai');
    // Швидкий імпорт: одразу в бібліотеку, без кроку рев'ю.
    const autoSave = (job.input as { autoSave?: { tags: string[] } | null }).autoSave;
    if (autoSave) {
      // Пісня з цим посиланням уже є — не дублюємо.
      const existing = result.sourceUrl
        ? await ctx.prisma.song.findFirst({
            where: { teamId: job.teamId, sourceUrl: result.sourceUrl },
          })
        : null;
      const songId =
        existing?.id ?? (await saveImportedSong(ctx.prisma, job.teamId, result, autoSave.tags));
      result = {
        ...result,
        songId,
        warnings: existing
          ? [`Така пісня вже була в бібліотеці («${existing.title}») — використано її.`]
          : result.warnings,
      };
    }
    await ctx.prisma.importJob.update({ where: { id: job.id }, data: { result } });
    await importProgress(ctx, job, 'done');
  } catch (err) {
    await importFailed(ctx, job, err, 'Не вдалося обробити текст пісні');
  }
}
