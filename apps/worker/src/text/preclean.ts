// Pre-clean без ШІ (розділ 6.1, крок 2 і 6.3): акорди, HTML-сутності, пробіли, апострофи, сміття.

const CHORD =
  /^[A-H][#b♯♭]?(m|maj|min|dim|aug|sus|add|M)?\d*((sus|add|maj|dim|aug)\d*)*(\/[A-H][#b♯♭]?)?$/;
/** Токени, що трапляються в рядках акордів і не є ні акордом, ні словом: такти, повтори, паузи. */
const NEUTRAL =
  /^(\|:?|:\||\|+|\/+|-|–|—|%|\.|\(?[xх×]\d+\)?|\(?\d+[xх×]\)?|N\.?C\.?|\(?\d{1,2}\)?)$/i;

export function isChordToken(token: string): boolean {
  // «(Am)», «[G]» — акорд у дужках
  return CHORD.test(token.replace(/^[([]|[)\]]$/g, ''));
}

/**
 * Рядок вважається акордовим, якщо ≥ 70 % токенів — акорди, або якщо в ньому самі лише
 * позначки тактів чи пауз («| H /// | G#m /// |», «N.C.», «|: :|»).
 */
export function isChordLine(line: string): boolean {
  const all = line.trim().split(/\s+/).filter(Boolean);
  const tokens = all.filter((t) => !NEUTRAL.test(t));
  if (tokens.length === 0) return all.length > 0;
  const chords = tokens.filter(isChordToken).length;
  return chords / tokens.length >= 0.7;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  nbsp: ' ',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  laquo: '«',
  raquo: '»',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1]?.toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/** Короткі рядки-сміття з вебсторінок: реклама, кнопки соцмереж тощо. */
const JUNK_LINE =
  /^(chords?|акорди|реклама|advertisement|поділитися|поделиться|share(\s+on\s+\w+)?|друкувати|друк|печать|print|tweet|facebook|twitter|telegram|viber|whatsapp|instagram|copy link|скопіювати посилання|завантажити|скачать|download|підписатися|подписаться|subscribe|коментарі|комментарии|comments?)[\s:.!]*$/i;

export function preClean(raw: string): string {
  const text = decodeEntities(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\u00a0\u2000-\u200b\u202f]/g, ' ')
    // ' ’ ` ʼ всередині слова → ʼ
    .replace(/(?<=\p{L})['’`ʼ′](?=\p{L})/gu, 'ʼ');

  const out: string[] = [];
  for (const rawLine of text.split('\n')) {
    if (isChordLine(rawLine)) continue;
    const line = rawLine
      // інлайн-акорди [Am] і (G); мітки на кшталт [Chorus] і «(x2)» лишаються
      .replace(/[([]([^\])\s]{1,10})[)\]]/g, (match, inner: string) =>
        isChordToken(inner) ? '' : match,
      )
      .replace(/ {2,}/g, ' ')
      .trim();
    if (JUNK_LINE.test(line)) continue;
    if (line === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}
