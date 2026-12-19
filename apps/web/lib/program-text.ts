import { audioSource } from '@ws/shared';

/** Програма, вставлена текстом при створенні: сторінка програми додає її пункти одразу. */
const key = (id: string) => `ws:paste:${id}`;

export function storePastedProgram(id: string, text: string): void {
  try {
    sessionStorage.setItem(key(id), text);
  } catch {
    // сховище недоступне — пункти можна вставити вручну
  }
}

export function takePastedProgram(id: string): string | null {
  try {
    const text = sessionStorage.getItem(key(id));
    sessionStorage.removeItem(key(id));
    return text;
  } catch {
    return null;
  }
}

const NUMBERED = /^\d{1,2}[.)]\s+/;

/**
 * Перший рядок — назва програми, якщо він не пункт, не розділ і не посилання,
 * а після нього йде ще щось. Дата «03.12» з назви підставляється в дату служіння.
 */
export function splitProgramText(
  raw: string,
  now: Date = new Date(),
): { name: string | null; date: Date | null; body: string } {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((l) => l.trim());
  const head = lines[first]?.trim() ?? '';
  const rest = lines
    .slice(first + 1)
    .join('\n')
    .trim();
  const isTitle =
    head.length > 0 &&
    head.length <= 120 &&
    rest.length > 0 &&
    !NUMBERED.test(head) &&
    !head.endsWith(':') &&
    !/^https?:/i.test(head);
  if (!isTitle) return { name: null, date: null, body: raw.trim() };
  const m = /(?:^|\D)(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?:\D|$)/.exec(head);
  let date: Date | null = null;
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]) - 1;
    let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : now.getFullYear();
    const candidate = new Date(year, month, day);
    // без року і дата вже давно минула — це наступний рік
    if (!m[3] && candidate.getTime() < now.getTime() - 60 * 86_400_000) year += 1;
    const d = new Date(year, month, day);
    if (d.getMonth() === month && d.getDate() === day) date = d;
  }
  return { name: head, date, body: rest };
}

/** Посилання з тексту: по одному на рядок чи через пробіл, без повторів. */
export function audioLinks(text: string): { links: string[]; bad: string[] } {
  const words = [...new Set(text.split(/\s+/).filter(Boolean))];
  return {
    links: words.filter((w) => audioSource(w)),
    bad: words.filter((w) => /^https?:/i.test(w) && !audioSource(w)),
  };
}
