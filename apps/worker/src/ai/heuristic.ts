// Евристичний парсер — фолбек без ШІ (розділ 7.4):
// порожній рядок = межа строфи, підписи «Куплет/Приспів/…», повтори = приспів.
// Правила перевірено на корпусі реальних текстів (holychords.pro) і типових форматів —
// див. __tests__/corpus.ts.
import {
  makeSectionCode,
  makeSectionLabel,
  SECTION_LABELS,
  type ParsedSong,
  type SectionType,
} from '@ws/shared';
import { UserError } from '../errors';

export type Hints = {
  title?: string;
  author?: string;
  key?: string;
  tempo?: number;
  videoUrl?: string;
};

export type Label = {
  type: SectionType;
  /** Номер із підпису («Куплет 2», «2 Бридж», «Приспів 1»), якщо є. */
  number: number | null;
  repeat: number;
  /** Текст пісні в тому ж рядку, що й підпис. */
  rest: string;
  /** Підпис як його написали, без номера, повторів і двокрапки («Заспів», «Програш», «Міст»). */
  text: string;
};

// Порядок важливий: «Перед приспів» і «Пост-приспів» мають перевірятися раніше за «Приспів».
const NAMES: Array<[SectionType, RegExp]> = [
  [
    'PRE_CHORUS',
    /^(перед\s*-?\s*приспів|передприспів|pre[\s-]?chorus|pre|пред\s*-?\s*припев|предприпев|запів|запев|заспів)/iu,
  ],
  ['TAG', /^(тег|tag|пост[\s-]*приспів|пост[\s-]*припев|post[\s-]?chorus|кода|coda|vamp|вамп)/iu],
  ['CHORUS', /^(приспів|припев|приспев|chorus|refrain|рефрен|прис\.|пр\.)/iu],
  ['VERSE', /^(куплет|verse|стих|строфа|купл\.|verso)/iu],
  ['BRIDGE', /^(бридж|брідж|bridge|міст|мост|бр\.)/iu],
  ['INTRO', /^(вступ|інтро|интро|intro)/iu],
  [
    'OUTRO',
    /^(закінчення|кінцівка|в\s*кінці|кінець|концовка|окончание|конец|outro|ending|фінал|final)/iu,
  ],
  [
    'OTHER',
    /^(програш|проигрыш|interlude|instrumental|solo|соло|модуляція|модуляция|перехід|переход|turnaround|chords|акорди|break|брейк)/iu,
  ],
];

/** Підписи, які замінюємо українською канонічною назвою; решту («Заспів», «Міст») лишаємо як є. */
const CANONICAL =
  /^(куплет|verse|стих|купл\.|приспів|припев|chorus|прис\.|пр\.|перед\s*-?\s*приспів|передприспів|pre[\s-]?chorus|pre|бридж|брідж|bridge|бр\.|вступ|інтро|intro|закінчення|outro|тег|tag)$/iu;

/** Короткі коди секцій: «V1:», «C:», «PC:», «B:». Без двокрапки «C» — це акорд. */
const SHORT_CODES: Record<string, SectionType> = {
  v: 'VERSE',
  pc: 'PRE_CHORUS',
  c: 'CHORUS',
  b: 'BRIDGE',
  t: 'TAG',
  i: 'INTRO',
  o: 'OUTRO',
};

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 };

/** «x2», «(2 рази)», «/2р/», «×3», «2 раза», «3 times» — на початку рядка. */
const REPEAT_AT_START =
  /^\s*[([/]?\s*(?:[xх×]\s*(\d{1,2})|(\d{1,2})\s*[xх×](?!\s*\d)|(\d{1,2})\s*(?:рази|раза|раз|р\.?|times|time))\s*[)\]/]?/iu;
/** Рядок, що складається лише з маркера повтору: «(2 рази)», «x2». */
const REPEAT_ONLY =
  /^\s*[([/]?\s*(?:[xх×]\s*\d{1,2}|\d{1,2}\s*[xх×]|\d{1,2}\s*(?:рази|раза|раз|р\.?|times|time))\s*[)\]/]?\s*\.?$/iu;
/** Маркер повтору в кінці рядка: «Святий ×2», «Ти мій Бог - 2р.», «…життя (3 рази)». */
const TRAILING_REPEAT =
  /\s*[-–—]?\s*[([/]?\s*(?:[xх×]\s*\d{1,2}|\d{1,2}\s*[xх×]|\d{1,2}\s*(?:рази|раза|раз|р\.|р|times|time))\s*[)\]/]?\s*\.?$/iu;
/** Рядок-роздільник: «---», «***», «===». */
const SEPARATOR = /^[\s\-–—=_*·.~|:]+$/u;
/** Підписи без тексту, які є лише інструментальною вказівкою, а не секцією. */
const INSTRUMENTAL = new Set<SectionType>(['INTRO', 'OUTRO', 'OTHER']);

function readRepeat(match: RegExpExecArray | null): number {
  if (!match) return 1;
  return Number(match[1] ?? match[2] ?? match[3] ?? 1) || 1;
}

function verse(number: number | null, rest: string): Label {
  return { type: 'VERSE', number, repeat: 1, rest: rest.trim(), text: '' };
}

/** Розпізнає рядок-підпис секції. `rest` — текст пісні в тому ж рядку (якщо є). */
export function parseLabel(line: string, atBlockStart = false): Label | null {
  let s = line.trim();
  // «[Chorus] x2», «(Приспів):» — дужки навколо підпису
  const bracketed = /^[([]\s*([^\])]+?)\s*[)\]]\s*(.*)$/u.exec(s);
  if (bracketed && !REPEAT_ONLY.test(bracketed[1]!)) s = `${bracketed[1]} ${bracketed[2]}`.trim();

  // «1. Текст», «2) Текст», «3.» — нумерований куплет
  const numbered = /^(\d{1,2})[.)](?:\s+(.*))?$/u.exec(s);
  if (numbered) return verse(Number(numbered[1]), numbered[2] ?? '');
  // «I», «II.», «III:» — римська нумерація куплетів
  const roman = /^(i{1,3}|iv|vi{0,3})\s*[.):]?$/i.exec(s);
  if (roman) return verse(ROMAN[roman[1]!.toLowerCase()] ?? null, '');
  // «V1:», «C:», «PC:», «B: текст»
  const code =
    /^(pc|v|c|b|t|i|o)\s*(\d{1,2})?\s*:\s*(.*)$/i.exec(s) ?? /^(pc|v)\s*(\d{1,2})$/i.exec(s);
  if (code) {
    const type = SHORT_CODES[code[1]!.toLowerCase()]!;
    return {
      type,
      number: code[2] ? Number(code[2]) : null,
      repeat: 1,
      rest: (code[3] ?? '').trim(),
      text: '',
    };
  }

  // Номер перед назвою: «2 Бридж:», «1-й куплет», «2Verse:»
  let number: number | null = null;
  let body = s;
  const prefixed = /^(\d{1,2})\s*(?:-?\s*(?:й|ий|го|я|а|st|nd|rd|th))?\s*(?=\p{L})/iu.exec(s);
  if (prefixed) {
    number = Number(prefixed[1]);
    body = s.slice(prefixed[0].length);
  }
  // «Last Chorus», «Останній приспів»
  const adjective = /^(last|final|останній|остання|фінальний|заключний)\s+(?=\p{L})/iu.exec(body);
  const named = adjective ? body.slice(adjective[0].length) : body;

  for (const [type, name] of NAMES) {
    const match = name.exec(named);
    if (!match) continue;
    let tail = named.slice(match[0].length);
    if (/^\p{L}/u.test(tail)) continue; // «Приспівуючи…» — це текст, а не підпис

    // «Приспів 2» — номер; «Приспів 2 р.», «Приспів 2x» — повтор (число належить маркеру)
    const numberAfter =
      /^\s*(\d{1,2})(?!\d)(?!\s*(?:[xх×](?!\s*\d)|рази|раза|раз\b|р\b|р\.|times|time))/iu.exec(
        tail,
      );
    if (numberAfter) {
      number ??= Number(numberAfter[1]);
      tail = tail.slice(numberAfter[0].length);
    }
    let repeat = 1;
    const before = REPEAT_AT_START.exec(tail);
    if (before) {
      repeat = readRepeat(before);
      tail = tail.slice(before[0].length);
    }
    const colon = /^\s*[:.]/.exec(tail);
    if (colon) tail = tail.slice(colon[0].length);
    const after = REPEAT_AT_START.exec(tail);
    if (after) {
      repeat = readRepeat(after);
      tail = tail.slice(after[0].length);
    }
    const rest = tail.trim();
    if (rest && !colon) continue; // «Міст через річку» — текст без двокрапки
    const text = (adjective ? `${adjective[1]} ` : '') + match[0];
    return { type, number, repeat, rest, text: text.trim() };
  }

  // «1 Текст» на початку блоку — номер куплета без крапки (як у збірниках гімнів)
  if (atBlockStart && prefixed && number !== null && /^\p{Lu}/u.test(body)) {
    return verse(number, body);
  }
  return null;
}

const AUTHOR_LINE =
  /^(автор(?: слів| тексту)?|слова(?: і музика| и музыка)?|музика|музыка|виконавець|исполнитель|author|artist|words(?: and music)?|music)\s*[:—–-]\s*(.+)$/iu;

export function detectLanguage(text: string): string {
  const uk = (text.match(/[іїєґ]/giu) ?? []).length;
  const ru = (text.match(/[ыэъё]/giu) ?? []).length;
  const cyrillic = (text.match(/[Ѐ-ӿ]/gu) ?? []).length;
  const latin = (text.match(/[a-z]/giu) ?? []).length;
  if (cyrillic >= latin) return ru > uk ? 'ru' : 'uk';
  return 'en';
}

/** Порівняння строф без урахування регістру, розділових знаків і порожніх рядків. */
const fingerprint = (lines: string[]) =>
  lines
    .join('\n')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** Прибирає маркер повтору в кінці рядка. */
export function cleanLine(line: string): string {
  return line.replace(TRAILING_REPEAT, '').trim();
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Block = { label: Label | null; lines: string[]; repeat: number };
type Draft = {
  type: SectionType | null;
  number: number | null;
  text: string;
  lines: string[];
};

export function parseHeuristic(text: string, hints: Hints = {}): ParsedSong {
  let author = hints.author?.trim() || null;
  const lines: string[] = [];
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trim();
    const authorMatch = i < 6 ? AUTHOR_LINE.exec(line) : null;
    if (authorMatch) {
      author ??= authorMatch[2]!.trim();
      continue;
    }
    lines.push(line);
  }

  // 1. Блоки: порожній рядок або підпис починають новий блок; «(2 рази)» окремим рядком —
  //    повтор блоку; маркер у кінці рядка прибирається.
  const blocks: Block[] = [];
  let current: Block | null = null;
  const close = () => {
    if (current && (current.label || current.lines.length > 0)) blocks.push(current);
    current = null;
  };
  for (const line of lines) {
    if (line === '' || SEPARATOR.test(line)) {
      close();
      continue;
    }
    if (REPEAT_ONLY.test(line)) {
      const target = current?.lines.length ? current : blocks[blocks.length - 1];
      if (target) target.repeat = readRepeat(REPEAT_AT_START.exec(line));
      continue;
    }
    const label = parseLabel(line, current === null);
    if (label) {
      close();
      const rest = label.rest ? cleanLine(label.rest) : '';
      current = { label, lines: rest ? [rest] : [], repeat: label.repeat };
      continue;
    }
    const cleaned = cleanLine(line);
    if (!cleaned) continue;
    current ??= { label: null, lines: [], repeat: 1 };
    current.lines.push(cleaned);
  }
  close();

  // 2. Назва: підказка або перший однорядковий блок.
  let title = hints.title?.trim() || '';
  const first = blocks[0];
  if (first && !first.label && first.lines.length === 1 && blocks.length > 1) {
    const candidate = first.lines[0]!;
    if (!title && candidate.length <= 80) {
      title = candidate;
      blocks.shift();
    } else if (title && candidate.toLowerCase() === title.toLowerCase()) {
      blocks.shift();
    }
  }

  // 3. Секції та порядок. У підписаних текстах порожній рядок усередині секції — це межа строфи,
  //    а не нова секція: непідписаний блок після підписаного приєднується до нього як строфа.
  //    Секція порівнюється з уже відомими лише коли зібрана повністю.
  const drafts: Draft[] = [];
  const order: number[] = [];
  const hasLabels = blocks.some((b) => b.label);

  type Unit = { label: Label | null; stanzas: string[][]; repeat: number; closed: boolean };
  let open: Unit | null = null;

  const findRef = (label: Label) =>
    label.number !== null
      ? drafts.findIndex((d) => d.type === label.type && d.number === label.number)
      : drafts.findLastIndex((d) => d.type === label.type);

  const joinStanzas = (stanzas: string[][]) => stanzas.flatMap((s, i) => (i ? ['', ...s] : s));

  /** Зібрана секція: повтор відомої (цілком, ×n або за першими строфами) або нова. */
  const resolve = (label: Label | null, stanzas: string[][], repeat: number): void => {
    if (stanzas.length === 0) return;
    const lines = joinStanzas(stanzas);
    const key = fingerprint(lines);

    let index = drafts.findIndex((d) => fingerprint(d.lines) === key);
    if (index === -1) {
      // «Приспів: х2» із двічі виписаним текстом = відомий приспів ×2 (не ×4)
      index = drafts.findIndex((d) => {
        const one = fingerprint(d.lines);
        for (let n = 2; n <= 4; n++) {
          if (one.repeat(n) === key) {
            repeat = Math.max(repeat, n);
            return true;
          }
        }
        return false;
      });
    }
    if (index === -1 && stanzas.length > 1) {
      // Відома секція + нова строфа («Приспів» і дописаний хвіст): повтор + окрема частина
      for (let k = stanzas.length - 1; k >= 1; k--) {
        const head = fingerprint(joinStanzas(stanzas.slice(0, k)));
        const found = drafts.findIndex((d) => fingerprint(d.lines) === head);
        if (found !== -1) {
          for (let i = 0; i < repeat; i++) order.push(found);
          resolve(null, stanzas.slice(k), 1);
          return;
        }
      }
    }
    if (index === -1) {
      drafts.push({
        type: label?.type ?? null,
        number: label?.number ?? null,
        text: label?.text ?? '',
        lines,
      });
      index = drafts.length - 1;
    }
    for (let i = 0; i < repeat; i++) order.push(index);
  };

  const flush = () => {
    if (open) resolve(open.label, open.stanzas, open.repeat);
    open = null;
  };

  for (const block of blocks) {
    if (block.label) {
      flush();
      open = { label: block.label, stanzas: [], repeat: block.repeat, closed: false };
      if (block.lines.length > 0) {
        open.stanzas.push(block.lines);
        continue;
      }
      // Підпис без тексту: «Приспів» = повторити відомий приспів; «Програш» — не секція;
      // інакше текст секції йде наступним блоком.
      const target = INSTRUMENTAL.has(block.label.type) ? -1 : findRef(block.label);
      if (target !== -1) {
        for (let i = 0; i < block.repeat; i++) order.push(target);
        open.closed = true;
      } else if (INSTRUMENTAL.has(block.label.type)) {
        open.closed = true;
      }
      continue;
    }

    if (open && open.label && !open.closed && hasLabels) {
      open.stanzas.push(block.lines);
      if (block.repeat > 1 && open.repeat === 1) open.repeat = block.repeat;
      continue;
    }
    flush();
    open = { label: null, stanzas: [block.lines], repeat: block.repeat, closed: false };
  }
  flush();

  if (drafts.length === 0) throw new UserError('Не вдалося знайти текст пісні');

  // 4. Типи для непідписаних блоків: повтор = приспів, решта = куплети.
  const uses = new Map<number, number>();
  for (const index of order) uses.set(index, (uses.get(index) ?? 0) + 1);
  const hasRepeats = [...uses.values()].some((n) => n > 1);
  const types = drafts.map((draft, index): SectionType => {
    if (draft.type) return draft.type;
    return !hasLabels && (uses.get(index) ?? 0) > 1 ? 'CHORUS' : 'VERSE';
  });

  // 5. Коди — за типом; підписи — як написав автор («Заспів 2», «Програш»), канонічні — українською.
  const counters = new Map<SectionType, number>();
  const perType = new Map<SectionType, number>();
  for (const type of types) perType.set(type, (perType.get(type) ?? 0) + 1);
  const usedLabels = new Set<string>();
  const sections = drafts.map((draft, index) => {
    const type = types[index]!;
    const n = (counters.get(type) ?? 0) + 1;
    counters.set(type, n);

    let label: string;
    if (type === 'VERSE' || !draft.text || CANONICAL.test(draft.text)) {
      label =
        type === 'VERSE'
          ? makeSectionLabel(type, draft.number ?? n)
          : (perType.get(type) ?? 1) > 1
            ? `${SECTION_LABELS[type]} ${draft.number ?? n}`
            : makeSectionLabel(type, 1);
    } else {
      label = capitalize(draft.text) + (draft.number !== null ? ` ${draft.number}` : '');
    }
    for (let k = 2; usedLabels.has(label.toLowerCase()); k++) label = `${label} (${k})`;
    usedLabels.add(label.toLowerCase());

    return { code: makeSectionCode(type, n), type, label, lines: draft.lines };
  });

  const warnings = ['Розмітку зроблено без ШІ — перевірте секції та порядок.'];
  if (!hasLabels) warnings.push('Секції не підписані, визначено евристично.');

  return {
    title: title || 'Без назви',
    author,
    key: hints.key?.trim() || null,
    tempo: hints.tempo ?? null,
    videoUrl: hints.videoUrl ?? null,
    language: detectLanguage(text),
    sections,
    order: order.map((index) => sections[index]!.code),
    confidence: hasLabels ? 0.75 : hasRepeats ? 0.5 : 0.4,
    warnings,
  };
}
