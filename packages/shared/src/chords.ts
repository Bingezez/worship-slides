/** Акорди: ключ рядка для пошуку та транспонування (зміна тональності). */

// Схожі латинські й кириличні літери: тексти з різних джерел змішують їх, а на вигляд рядки однакові.
const LATIN_TO_CYRILLIC: Record<string, string> = {
  ï: 'ї',
  a: 'а',
  c: 'с',
  e: 'е',
  o: 'о',
  p: 'р',
  x: 'х',
  y: 'у',
  i: 'і',
  k: 'к',
  m: 'м',
  t: 'т',
  h: 'н',
  b: 'в',
};
const CYRILLIC_TO_LATIN: Record<string, string> = {
  А: 'A',
  В: 'B',
  С: 'C',
  Е: 'E',
  Н: 'H',
  м: 'm',
  а: 'a',
  і: 'i',
  о: 'o',
  с: 'c',
  е: 'e',
  М: 'M',
};

/** Рядок слів → ключ, за яким зберігаються його акорди (без регістру, розділових знаків і «двійників» літер). */
export function chordKey(line: string): string {
  return line
    .toLowerCase()
    .replace(/[a-zï]/g, (ch) => LATIN_TO_CYRILLIC[ch] ?? ch)
    .replace(/[ʼ’'`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BASE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };

/** У пісні є «H» — значить, запис німецький: H = сі, B = сі-бемоль. */
export function usesGermanB(...texts: Array<string | null | undefined>): boolean {
  return texts.some((t) => /(^|[\s/(|])H(?![a-zа-яіїє])/.test(t ?? ''));
}

function shift(letter: string, accidental: string, semitones: number, german: boolean): string {
  let index = BASE[letter]!;
  if (german && letter === 'B') index = 10;
  if (accidental === '#' || accidental === '♯') index += 1;
  if (accidental === 'b' || accidental === '♭') index -= 1;
  const note = NOTES[(((index + semitones) % 12) + 12) % 12]!;
  if (!german) return note;
  return note === 'B' ? 'H' : note === 'A#' ? 'B' : note;
}

/** Один акорд («Am7», «F#/A#», «Hm») на N півтонів. */
export function transposeChord(chord: string, semitones: number, german = false): string {
  if (!semitones) return chord;
  return chord.replace(
    /(^|\/)([A-H])([#b♯♭]?)/g,
    (_m, lead: string, letter: string, accidental: string) =>
      lead + shift(letter, accidental, semitones, german),
  );
}

/** Рядок акордів: транспонує лише слова, схожі на акорди; решта лишається як є. */
export function transposeLine(line: string, semitones: number, german = false): string {
  if (!semitones) return line;
  return line
    .split(/(\s+)/)
    .map((token) =>
      /^[([]?[A-H][#b♯♭]?(m|maj|min|dim|aug|sus|add|M)?\d*[^\s]*$/.test(token)
        ? token.replace(/[A-H][^\s()[\]]*/, (chord) => transposeChord(chord, semitones, german))
        : token,
    )
    .join('');
}

/** Назва зсуву для вибору тональності: «оригінал», «+2», «−3». */
export const TRANSPOSE_RANGE = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6] as const;

const CHORD =
  /^[A-H][#b♯♭]?(m|maj|min|dim|aug|sus|add|M)?\d*((sus|add|maj|dim|aug)\d*)*(\/[A-H][#b♯♭]?)?$/;
const NEUTRAL =
  /^(\|:?|:\||\|+|\/+|-|–|—|%|\.|\(?[xх×]\d+\)?|\(?\d+[xх×]\)?|N\.?C\.?|\(?\d{1,2}\)?)$/i;

const toLatin = (line: string) =>
  line.replace(/[АВСЕНМмаіосе]/g, (ch) => CYRILLIC_TO_LATIN[ch] ?? ch);
const isChord = (token: string) => CHORD.test(token.replace(/^[([]|[)\]]$/g, ''));

/** Рядок, що складається з акордів (допускаються такти, повтори, паузи). Повертає його латиницею або null. */
export function chordsLine(line: string): string | null {
  const latin = toLatin(line).trim().replace(/\s+/g, ' ');
  const tokens = latin.split(' ').filter((t) => t && !NEUTRAL.test(t));
  if (tokens.length === 0) return null;
  const chords = tokens.filter(isChord).length;
  return chords > 0 && chords / tokens.length >= 0.7 ? latin : null;
}

/**
 * Текст пісні з акордами над словами → { ключ рядка слів → акорди над ним }.
 * Береться перше входження кожного рядка.
 */
export function extractChordSheet(raw: string): Record<string, string> {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const chords: Record<string, string> = {};
  for (let i = 0; i < lines.length - 1; i++) {
    const found = chordsLine(lines[i]!);
    const next = lines[i + 1]!;
    if (!found || !next.trim() || chordsLine(next)) continue;
    const key = chordKey(next);
    if (key && !(key in chords)) chords[key] = found;
  }
  return chords;
}
