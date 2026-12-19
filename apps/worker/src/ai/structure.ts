// AI-structure (розділ 6.1, крок 3 і 7.4): кеш → ШІ → zod → 1 retry → фолбек на евристику.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ParsedSongZ, SectionTypeZ, type ParsedSong } from '@ws/shared';
import { AiUnavailableError, type AiClient, type ChatTurn } from './client';
import { parseHeuristic, type Hints } from './heuristic';
import {
  retryPrompt,
  STRUCTURE_PROMPT_VERSION,
  STRUCTURE_SYSTEM_PROMPT,
  structureUserPrompt,
} from './prompts/structure';
import { findAlteredLines } from './verify';

export interface Cache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export type StructureDeps = {
  ai: AiClient | null;
  cache: Cache;
  warn?: (message: string) => void;
};

const CACHE_TTL_SECONDS = 7 * 24 * 3600;

/** Схема для structured output: без min/max, їх перевіряє ParsedSongZ після відповіді. */
const LlmSongZ = z.object({
  title: z.string(),
  author: z.string().nullable(),
  key: z.string().nullable(),
  language: z.string(),
  sections: z.array(
    z.object({
      code: z.string(),
      type: SectionTypeZ,
      label: z.string(),
      lines: z.array(z.string()),
    }),
  ),
  order: z.array(z.string()),
  confidence: z.number(),
  warnings: z.array(z.string()),
});

/** Прибирає дрібні огріхи розмітки, які не варті повторного запиту. */
function tidy(raw: z.infer<typeof LlmSongZ>, hints: Hints): unknown {
  const used = new Set<string>();
  const sections = raw.sections
    .map((s) => ({ ...s, lines: s.lines.map((l) => l.trim()).filter(Boolean) }))
    .filter((s) => s.lines.length > 0)
    .map((s) => {
      let code = s.code.trim() || 'X';
      for (let n = 2; used.has(code); n++) code = `${s.code.trim() || 'X'}${n}`;
      used.add(code);
      return { ...s, code, label: s.label.trim() || code };
    });

  const order = raw.order.map((c) => c.trim()).filter((c) => used.has(c));
  return {
    title: raw.title.trim() || hints.title?.trim() || 'Без назви',
    author: raw.author?.trim() || hints.author?.trim() || null,
    key: raw.key?.trim() || hints.key?.trim() || null,
    tempo: hints.tempo ?? null,
    videoUrl: hints.videoUrl ?? null,
    language: raw.language.trim() || 'uk',
    sections,
    order: order.length > 0 ? order : sections.map((s) => s.code),
    confidence: Math.min(1, Math.max(0, raw.confidence)),
    warnings: raw.warnings.map((w) => w.trim()).filter(Boolean),
  };
}

async function askAi(ai: AiClient, text: string, hints: Hints): Promise<ParsedSong | null> {
  const messages: ChatTurn[] = [{ role: 'user', content: structureUserPrompt(text, hints) }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, raw } = await ai.json({
      system: STRUCTURE_SYSTEM_PROMPT,
      messages,
      schema: LlmSongZ,
      schemaName: 'parsed_song',
    });
    const loose = LlmSongZ.safeParse(data);
    const strict = loose.success ? ParsedSongZ.safeParse(tidy(loose.data, hints)) : loose;
    if (strict.success) return strict.data as ParsedSong;

    // Один retry з текстом помилки валідації в промпті.
    messages.push(
      { role: 'assistant', content: raw || JSON.stringify(data) },
      { role: 'user', content: retryPrompt(z.prettifyError(strict.error)) },
    );
  }
  return null;
}

function fallback(text: string, hints: Hints, reason: string): { song: ParsedSong; usedAi: false } {
  const song = parseHeuristic(text, hints);
  return { song: { ...song, warnings: [reason, ...song.warnings] }, usedAi: false };
}

/**
 * Структурує очищений текст пісні.
 * @param text результат preClean (акорди та сміття вже прибрано)
 */
export async function structureSong(
  deps: StructureDeps,
  text: string,
  hints: Hints,
): Promise<{ song: ParsedSong; usedAi: boolean }> {
  const { ai, cache } = deps;
  if (!ai) return { song: parseHeuristic(text, hints), usedAi: false };

  const cacheKey = `ai:structure:${STRUCTURE_PROMPT_VERSION}:${createHash('sha256')
    .update([ai.provider, ai.model, hints.title ?? '', hints.author ?? '', text].join('\n'))
    .digest('hex')}`;
  const cached = ParsedSongZ.safeParse(safeJson(await cache.get(cacheKey)));
  if (cached.success) return { song: cached.data, usedAi: true };

  let song: ParsedSong | null;
  try {
    song = await askAi(ai, text, hints);
  } catch (err) {
    if (!(err instanceof AiUnavailableError)) throw err;
    deps.warn?.(`ШІ недоступний: ${err.message}`);
    return fallback(text, hints, `${err.message}. Розмітку зроблено без ШІ.`);
  }
  if (!song) {
    return fallback(text, hints, 'ШІ не зміг розмітити текст. Розмітку зроблено евристично.');
  }

  // «ШІ змінив слова» (розділ 18): текст входу має містити кожен рядок виходу.
  const altered = findAlteredLines(
    text,
    song.sections.flatMap((s) => s.lines),
  );
  if (altered.length > 0) {
    song = {
      ...song,
      confidence: Math.min(song.confidence, 0.5),
      warnings: [
        ...song.warnings,
        ...altered
          .slice(0, 3)
          .map((line) => `Перевірте рядок — такого немає в оригіналі: «${line}»`),
        ...(altered.length > 3
          ? [`…і ще ${altered.length - 3} рядків відрізняються від оригіналу.`]
          : []),
      ],
    };
  }

  const unused = song.sections.filter((s) => !song!.order.includes(s.code)).map((s) => s.label);
  if (unused.length > 0) {
    song = {
      ...song,
      warnings: [...song.warnings, `Не входить у порядок виконання: ${unused.join(', ')}`],
    };
  }

  await cache.set(cacheKey, JSON.stringify(song), CACHE_TTL_SECONDS);
  return { song, usedAi: true };
}

function safeJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
