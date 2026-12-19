export type SplitOptions = {
  /** Максимум рядків на слайд. */
  maxLines: number;
  /** Максимум символів у рядку; довші рядки переносяться. */
  maxChars: number;
};

export const DEFAULT_SPLIT: SplitOptions = { maxLines: 4, maxChars: 40 };

const PUNCTUATION = new Set([',', ';', ':', '.', '!', '?', '—', '–', '…']);

/**
 * Переносить рядок, довший за maxChars, по пробілу, найближчому до середини.
 * Пробіл після розділового знака має перевагу. Слова не змінюються:
 * `wrapLine(x).join(' ') === x`.
 */
export function wrapLine(line: string, maxChars: number): string[] {
  const text = line.trim().replace(/\s+/g, ' ');
  if (maxChars < 1 || text.length <= maxChars) return text ? [text] : [];

  const mid = text.length / 2;
  let best = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 1; i < text.length - 1; i++) {
    if (text[i] !== ' ') continue;
    let score = Math.abs(i - mid);
    if (PUNCTUATION.has(text[i - 1]!)) score -= text.length * 0.15;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best === -1) return [text];

  return [...wrapLine(text.slice(0, best), maxChars), ...wrapLine(text.slice(best + 1), maxChars)];
}

/** Розділовий порожній рядок усередині секції — межа строфи. */
const BREAK = '';

/**
 * Детерміноване розбиття рядків секції на слайди.
 * 0. Порожній рядок — межа строфи: строфи ніколи не змішуються на одному слайді.
 * 1. Довгі рядки переносяться (wrapLine); частини одного рядка тримаються разом.
 * 2. Жадібне групування по maxLines.
 * 3. Якщо останній слайд має 1 рядок, а попередній ≥ 3 — перебалансування (3+1 → 2+2).
 */
export function splitSection(lines: string[], opts: SplitOptions): string[][] {
  const stanzas: string[][] = [[]];
  for (const line of lines) {
    if (line.trim() === BREAK) {
      if (stanzas[stanzas.length - 1]!.length > 0) stanzas.push([]);
    } else {
      stanzas[stanzas.length - 1]!.push(line);
    }
  }
  return stanzas.flatMap((stanza) => splitStanza(stanza, opts));
}

function splitStanza(lines: string[], opts: SplitOptions): string[][] {
  const maxLines = Math.max(1, Math.floor(opts.maxLines));
  const maxChars = Math.floor(opts.maxChars);

  // «Юніт» — один вихідний рядок, можливо перенесений на кілька екранних.
  const units: string[][] = [];
  for (const raw of lines) {
    const wrapped = wrapLine(raw, maxChars);
    if (wrapped.length === 0) continue;
    if (wrapped.length <= maxLines) {
      units.push(wrapped);
    } else {
      for (let i = 0; i < wrapped.length; i += maxLines) units.push(wrapped.slice(i, i + maxLines));
    }
  }

  const slides: string[][][] = [];
  let current: string[][] = [];
  let count = 0;
  for (const unit of units) {
    if (count > 0 && count + unit.length > maxLines) {
      slides.push(current);
      current = [];
      count = 0;
    }
    current.push(unit);
    count += unit.length;
  }
  if (current.length > 0) slides.push(current);

  if (slides.length >= 2) {
    const last = slides[slides.length - 1]!;
    const prev = slides[slides.length - 2]!;
    const lastLines = last.reduce((n, u) => n + u.length, 0);
    const prevLines = prev.reduce((n, u) => n + u.length, 0);
    const movable = prev[prev.length - 1]!;
    if (lastLines === 1 && prevLines >= 3 && movable.length === 1) {
      prev.pop();
      last.unshift(movable);
    }
  }

  return slides.map((slide) => slide.flat());
}

/** Текст редактора → слайди: порожній рядок розділяє слайди. */
export function textToSlides(text: string): string[][] {
  const slides: string[][] = [];
  let current: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (line) {
      current.push(line);
    } else if (current.length > 0) {
      slides.push(current);
      current = [];
    }
  }
  if (current.length > 0) slides.push(current);
  return slides;
}

/** Слайди → текст редактора. */
export function slidesToText(slides: string[][]): string {
  return slides.map((slide) => slide.join('\n')).join('\n\n');
}
