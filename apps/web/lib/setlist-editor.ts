import type {
  AudioCue,
  StageNotes,
  YoutubeRef,
  Presentation,
  Scripture,
  Setlist,
  SetlistItem,
  SetlistItemInput,
  ThemeOverride,
} from '@ws/shared';

/** Елемент сетліста в редакторі: key — стабільний ідентифікатор для drag&drop. */
export type DraftItem = {
  key: string;
  id?: string;
  type: SetlistItem['type'];
  songId: string | null;
  song: SetlistItem['song'];
  themeId: string | null;
  orderOverride: string[];
  /** Щойно імпортована презентація: сервер візьме сторінки з результату завдання. */
  presentationJobId?: string;
  presentation: Presentation | null;
  /** Для VIDEO: відео з бібліотеки. */
  mediaId: string | null;
  media: SetlistItem['media'];
  title: string;
  text: string;
  /** Для COUNTDOWN: момент, до якого йде відлік (ISO). */
  countdownTo: string | null;
  /** Стиль цього елемента поверх теми. */
  style: ThemeOverride | null;
  /** Для SCRIPTURE: переклад і посилання. */
  scripture: Scripture | null;
  /** Музика пункту. */
  audio: AudioCue | null;
  /** Запланована тривалість, секунди. */
  duration: number | null;
  /** Закреслено: лишається в програмі, але не показується. */
  skipped: boolean;
  /** TEXT без тексту: показувати назву на екрані. */
  showTitle: boolean;
  /** Підказки й ноти для екрана співаків. */
  stage: StageNotes | null;
  /** Для VIDEO: відео прямо з YouTube. */
  youtube: YoutubeRef | null;
  /** Для SONG: зсув тональності акордів у півтонах. */
  transpose: number;
  /** Для SONG: показувати акорди цієї пісні співакам. */
  showChords: boolean;
  /**
   * Тимчасовий рядок: пісня ще імпортується або шукається (швидке складання сценарію).
   * Такі рядки тримають місце в порядку, але на сервер не надсилаються.
   */
  pending?: { label: string; error?: string | null };
};

let counter = 0;
export const draftKey = (): string => `d${Date.now().toString(36)}${(counter++).toString(36)}`;

export function toDrafts(setlist: Setlist): DraftItem[] {
  return setlist.items.map((item) => ({
    key: item.id,
    id: item.id,
    type: item.type,
    songId: item.songId,
    song: item.song,
    themeId: item.themeId,
    orderOverride: item.orderOverride,
    presentation: item.presentation,
    mediaId: item.media?.id ?? null,
    media: item.media,
    title: item.title ?? '',
    text: item.text ?? '',
    countdownTo: item.countdownTo,
    style: item.style,
    scripture: item.scripture,
    audio: item.audio,
    duration: item.duration,
    skipped: item.skipped,
    showTitle: item.showTitle,
    stage: item.stage,
    youtube: item.youtube,
    transpose: item.transpose,
    showChords: item.showChords,
  }));
}

export function toInput(drafts: DraftItem[]): SetlistItemInput[] {
  return drafts
    .filter((d) => !d.pending)
    .map((d) => ({
      id: d.id,
      type: d.type,
      songId: d.songId,
      themeId: d.themeId,
      orderOverride: d.orderOverride,
      presentationJobId: d.presentationJobId ?? null,
      mediaId: d.mediaId,
      title: d.title.trim() || null,
      text: d.type === 'TEXT' ? d.text : null,
      countdownTo: d.type === 'COUNTDOWN' ? d.countdownTo : null,
      style: d.style,
      scripture: d.type === 'SCRIPTURE' ? d.scripture : null,
      audio: d.audio,
      duration: d.duration,
      skipped: d.skipped,
      showTitle: d.showTitle,
      stage: d.stage,
      youtube: d.type === 'VIDEO' ? d.youtube : null,
      transpose: d.type === 'SONG' ? d.transpose : 0,
      showChords: d.showChords,
      presentation: d.type === 'PRESENTATION' ? d.presentation : null,
    }));
}

/**
 * Після збереження сервер видає id новим елементам. Переносимо їх на чернетки за позицією
 * в надісланому списку, не чіпаючи правок, зроблених під час запиту.
 */
export function applySaved(current: DraftItem[], sentKeys: string[], saved: Setlist): DraftItem[] {
  return current.map((draft) => {
    const index = sentKeys.indexOf(draft.key);
    const savedItem = index === -1 ? undefined : saved.items[index];
    if (!savedItem) return draft;
    return {
      ...draft,
      id: savedItem.id,
      presentationJobId: undefined,
      presentation: savedItem.presentation,
    };
  });
}

/** Порядок секцій пісні в цьому служінні: власний або з пісні. */
export function effectiveOrder(draft: DraftItem): string[] {
  if (draft.orderOverride.length > 0) return draft.orderOverride;
  if (!draft.song) return [];
  return draft.song.order.length > 0 ? draft.song.order : draft.song.sections.map((s) => s.code);
}

const EMPTY: Omit<DraftItem, 'key' | 'type'> = {
  songId: null,
  song: null,
  themeId: null,
  orderOverride: [],
  presentation: null,
  mediaId: null,
  media: null,
  title: '',
  text: '',
  countdownTo: null,
  style: null,
  scripture: null,
  audio: null,
  duration: null,
  skipped: false,
  showTitle: true,
  stage: null,
  youtube: null,
  transpose: 0,
  showChords: true,
};

export function blankDraft(type: DraftItem['type'], extra: Partial<DraftItem> = {}): DraftItem {
  return { ...EMPTY, key: draftKey(), type, ...extra };
}

type SongLike = {
  id: string;
  title: string;
  author: string | null;
  key: string | null;
  hasChords?: boolean;
  order: string[];
  sections: Array<{ code: string; label: string }>;
};

/** Елемент-пісня з даних пісні (key можна передати, щоб замінити тимчасовий рядок на місці). */
export function songDraft(song: SongLike, key: string = draftKey()): DraftItem {
  return {
    ...EMPTY,
    key,
    type: 'SONG',
    songId: song.id,
    song: {
      id: song.id,
      title: song.title,
      author: song.author,
      key: song.key,
      hasChords: song.hasChords ?? false,
      order: song.order,
      sections: song.sections.map((s) => ({ code: s.code, label: s.label })),
    },
  };
}

/** Тимчасовий рядок «імпортую… / шукаю…». */
export function pendingDraft(label: string): DraftItem {
  return { ...EMPTY, key: draftKey(), type: 'SONG', pending: { label } };
}

const URL_LINE = /^https?:\/\/\S+$/i;
export const isUrlLine = (line: string): boolean => URL_LINE.test(line.trim());

export type ProgramLine = { header: boolean; title: string; duration: number | null };

const NUMBERED = /^\d{1,2}[.)]\s+/;
const MINUTES = /\s*\(\s*(\d{1,3})\s*(?:хв|мин|min)[^)]*\)\s*$/i;

/** Програма, скопійована з нотаток; null — це не програма. Рядок без номера на початку — назва. */
export function parseProgram(text: string): ProgramLine[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.filter((l) => NUMBERED.test(l)).length < 3) return null;
  return lines.flatMap((line, i): ProgramLine[] => {
    const numbered = NUMBERED.test(line);
    if (!numbered && line.endsWith(':'))
      return [{ header: true, title: line.slice(0, -1).trim(), duration: null }];
    if (!numbered && i === 0) return [];
    const body = line.replace(NUMBERED, '');
    const minutes = MINUTES.exec(body);
    const title = body.replace(MINUTES, '').trim().slice(0, 200);
    return title
      ? [{ header: false, title, duration: minutes ? Number(minutes[1]) * 60 : null }]
      : [];
  });
}

export type QuickInput =
  | { kind: 'empty' }
  /** Один рядок: посилання або назва для пошуку. */
  | { kind: 'single'; value: string; isUrl: boolean }
  /** Кілька рядків: посилання та/або назви пісень — додаються по черзі. */
  | { kind: 'list'; lines: string[]; hasUrls: boolean }
  /** Ціла програма: розділи («Прославлення:») і пронумеровані пункти. */
  | { kind: 'program'; lines: ProgramLine[] }
  /** Текст пісні — імпортується як одна пісня. */
  | { kind: 'lyrics'; text: string };

const MAX_TITLE_LENGTH = 70;
const MAX_LIST_LINES = 60;

/**
 * Що саме вставив користувач у рядок швидкого додавання.
 * Перелік назв без жодного посилання неоднозначний (може бути куплетом), тому остаточно
 * його перевіряє пошук по бібліотеці: якщо більшість рядків не знайдено — це текст пісні.
 */
export function classifyQuickInput(raw: string): QuickInput {
  const text = raw.replace(/\r\n?/g, '\n').trim();
  if (!text) return { kind: 'empty' };
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 1) return { kind: 'single', value: lines[0]!, isUrl: isUrlLine(lines[0]!) };

  const program = parseProgram(text);
  if (program) return { kind: 'program', lines: program };

  const urls = lines.filter(isUrlLine).length;
  if (urls === lines.length) return { kind: 'list', lines, hasUrls: true };

  const hasBlankLine = /\n\s*\n/.test(text);
  const shortLines = lines.every((l) => isUrlLine(l) || l.length <= MAX_TITLE_LENGTH);
  if (!hasBlankLine && shortLines && lines.length <= MAX_LIST_LINES) {
    return { kind: 'list', lines, hasUrls: urls > 0 };
  }
  return { kind: 'lyrics', text };
}

export const normalizeTitle = (value: string) =>
  value
    .toLowerCase()
    .replace(/[ʼ’'`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Найкращий збіг за назвою серед результатів пошуку: точний → початок → входження → перший. */
export function pickBestMatch<T extends { title: string }>(items: T[], query: string): T | null {
  if (items.length === 0) return null;
  const q = normalizeTitle(query);
  const titles = items.map((item) => normalizeTitle(item.title));
  const exact = titles.indexOf(q);
  if (exact !== -1) return items[exact]!;
  const starts = titles.findIndex((t) => t.startsWith(q));
  if (starts !== -1) return items[starts]!;
  const includes = titles.findIndex((t) => t.includes(q));
  return items[includes !== -1 ? includes : 0]!;
}

/** Вставити чернетки після пункту afterKey; null — у кінець, '' — на початок. */
export function insertAfter(
  items: DraftItem[],
  drafts: DraftItem[],
  afterKey: string | null,
): DraftItem[] {
  if (afterKey === '') return [...drafts, ...items];
  const at = afterKey === null ? -1 : items.findIndex((d) => d.key === afterKey);
  if (at === -1) return [...items, ...drafts];
  return [...items.slice(0, at + 1), ...drafts, ...items.slice(at + 1)];
}

/** Копія пункту: новий key, без id. */
export const cloneDraft = (draft: DraftItem): DraftItem => ({
  ...structuredClone(draft),
  key: draftKey(),
  id: undefined,
});

/**
 * Повернення до попереднього стану списку: пункти, які вже є на сервері, зберігають свій id,
 * щоб показ не збивався; видалені з сервера створюються заново.
 */
export function restoreIds(snapshot: DraftItem[], ids: Map<string, string>): DraftItem[] {
  return snapshot.map((d) => ({ ...d, id: ids.get(d.key) ?? d.id }));
}

const TITLES: Record<DraftItem['type'], string> = {
  SONG: 'Пісня',
  TEXT: 'Оголошення',
  SCRIPTURE: 'Писання',
  COUNTDOWN: 'Відлік',
  PRESENTATION: 'Презентація',
  VIDEO: 'Відео',
  IMAGE: 'Картинка',
  BLANK: 'Фон без слів',
  AUDIO: 'Музика',
  HEADER: 'Розділ',
};

/** Назва пункту для рядка списку. */
export function draftTitle(d: DraftItem): string {
  if (d.pending) return d.pending.label;
  switch (d.type) {
    case 'SONG':
      return d.title || (d.song?.title ?? 'Пісню видалено');
    case 'SCRIPTURE':
      return d.scripture?.reference || TITLES.SCRIPTURE;
    case 'PRESENTATION':
      return d.title || d.presentation?.name || TITLES.PRESENTATION;
    case 'VIDEO':
    case 'IMAGE':
      return d.title || d.media?.name || TITLES[d.type];
    case 'TEXT':
      return d.title || d.text.split('\n').find(Boolean) || TITLES.TEXT;
    default:
      return d.title || TITLES[d.type];
  }
}

/** Час початку кожного пункту (мс) і загальна тривалість (с). Без тривалості пункт — 0. */
export function schedule(
  items: Array<Pick<DraftItem, 'duration' | 'type'> & { skipped?: boolean }>,
  startMs: number,
): { starts: number[]; total: number } {
  let total = 0;
  const starts = items.map((d) => {
    const at = startMs + total * 1000;
    if (d.type !== 'HEADER' && !d.skipped) total += d.duration ?? 0;
    return at;
  });
  return { starts, total };
}

/** «5», «5:30», «1:05:00» → секунди; порожньо → null; нерозбірливе → undefined. */
export function parseDuration(raw: string): number | null | undefined {
  const text = raw.trim();
  if (!text) return null;
  if (!/^\d{1,3}(:[0-5]?\d){0,2}$/.test(text)) return undefined;
  const parts = text.split(':').map(Number);
  const seconds =
    parts.length === 1
      ? parts[0]! * 60
      : parts.length === 2
        ? parts[0]! * 60 + parts[1]!
        : parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  return seconds <= 86400 ? seconds : undefined;
}
