/**
 * Чиста логіка редактора пісні (розділ 11.2, крок «Рев'ю»):
 * секції можна перейменувати, злити, розділити, змінити тип; порядок — список із повторами.
 * Текст секції редагується як звичайний текст: порожній рядок розділяє слайди.
 */
import { makeSectionCode, makeSectionLabel, type SectionType, type SongCreate } from '@ws/shared';
import {
  buildDeck,
  slidesToText,
  splitSection,
  textToSlides,
  type DeckSlide,
  type SplitOptions,
} from '@ws/slide-engine';

export type EditorSection = {
  /** Стабільний ідентифікатор у межах редактора (коди V1, C… перераховуються під час збереження). */
  uid: string;
  type: SectionType;
  label: string;
  /** true — назву ввів користувач; інакше вона оновлюється разом із типом і номером. */
  customLabel: boolean;
  /** Слайди секції: порожній рядок розділяє слайди. */
  text: string;
  /** Вихідні рядки (до перенесення довгих) — щоб «розбити заново» могло їх зібрати назад. */
  sourceLines?: string[];
};

export type OrderEntry = { key: string; uid: string };

export type EditorSong = {
  title: string;
  author: string;
  key: string;
  tempo: string;
  videoUrl: string;
  ccliNumber: string;
  language: string;
  sourceUrl: string | null;
  tags: string;
  themeId: string | null;
  sections: EditorSection[];
  order: OrderEntry[];
};

type SourceSection = {
  code: string;
  type: SectionType;
  label: string;
  lines: string[];
  slides: string[][];
};

export type SourceSong = {
  title: string;
  author: string | null;
  key: string | null;
  tempo?: number | null;
  videoUrl?: string | null;
  ccliNumber?: string | null;
  language?: string | null;
  sourceUrl?: string | null;
  tags?: string[];
  themeId?: string | null;
  sections: SourceSection[];
  order: string[];
};

let counter = 0;
export const newKey = (): string => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

const words = (lines: string[]) => lines.join(' ').replace(/\s+/g, ' ').trim();

/** Коди та автоматичні назви секцій за їхнім типом і позицією. */
export function numbering(sections: EditorSection[]): Map<string, { code: string; label: string }> {
  const counters = new Map<SectionType, number>();
  const result = new Map<string, { code: string; label: string }>();
  for (const section of sections) {
    const n = (counters.get(section.type) ?? 0) + 1;
    counters.set(section.type, n);
    result.set(section.uid, {
      code: makeSectionCode(section.type, n),
      label: makeSectionLabel(section.type, n),
    });
  }
  return result;
}

export function emptySong(): EditorSong {
  const uid = newKey();
  return {
    title: '',
    author: '',
    key: '',
    tempo: '',
    videoUrl: '',
    ccliNumber: '',
    language: 'uk',
    sourceUrl: null,
    tags: '',
    themeId: null,
    sections: [{ uid, type: 'VERSE', label: 'Куплет 1', customLabel: false, text: '' }],
    order: [{ key: newKey(), uid }],
  };
}

export function fromSong(song: SourceSong): EditorSong {
  const sections: EditorSection[] = song.sections.map((s) => ({
    uid: s.code,
    type: s.type,
    label: s.label,
    customLabel: false,
    text: slidesToText(s.slides.length > 0 ? s.slides : [s.lines]),
    sourceLines: s.lines,
  }));
  const auto = numbering(sections);
  for (const section of sections)
    section.customLabel = section.label !== auto.get(section.uid)!.label;

  const known = new Set(sections.map((s) => s.uid));
  return {
    title: song.title,
    author: song.author ?? '',
    key: song.key ?? '',
    tempo: song.tempo ? String(song.tempo) : '',
    videoUrl: song.videoUrl ?? '',
    ccliNumber: song.ccliNumber ?? '',
    language: song.language ?? 'uk',
    sourceUrl: song.sourceUrl ?? null,
    tags: (song.tags ?? []).join(', '),
    themeId: song.themeId ?? null,
    sections,
    order: song.order.filter((code) => known.has(code)).map((uid) => ({ key: newKey(), uid })),
  };
}

/** Назва секції для показу: власна або автоматична. */
export function displayLabel(section: EditorSection, auto: Map<string, { label: string }>): string {
  return section.customLabel && section.label.trim()
    ? section.label.trim()
    : auto.get(section.uid)!.label;
}

/** Дані для POST /songs і PATCH /songs/:id. Порожні секції відкидаються. */
export function toPayload(song: EditorSong): SongCreate {
  const filled = song.sections.filter((s) => textToSlides(s.text).length > 0);
  const auto = numbering(filled);
  const sections = filled.map((s) => {
    const slides = textToSlides(s.text);
    const flat = slides.flat();
    // Вихідні рядки зберігаємо, доки слова в слайдах ті самі.
    const lines = s.sourceLines && words(s.sourceLines) === words(flat) ? s.sourceLines : flat;
    return {
      code: auto.get(s.uid)!.code,
      type: s.type,
      label: displayLabel(s, auto),
      lines,
      slides,
    };
  });
  const order = song.order.flatMap((entry) => {
    const code = auto.get(entry.uid)?.code;
    return code ? [code] : [];
  });
  const nullable = (value: string) => value.trim() || null;
  return {
    title: song.title.trim(),
    author: nullable(song.author),
    key: nullable(song.key),
    tempo: /^\d+$/.test(song.tempo.trim()) ? Number(song.tempo.trim()) : null,
    videoUrl: nullable(song.videoUrl),
    ccliNumber: nullable(song.ccliNumber),
    language: song.language || 'uk',
    sourceUrl: song.sourceUrl,
    themeId: song.themeId,
    tags: [
      ...new Set(
        song.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ],
    sections,
    order: order.length > 0 ? order : sections.map((s) => s.code),
  };
}

/** Слайди пісні в порядку виконання — для прев'ю. */
export function previewDeck(song: EditorSong): DeckSlide[] {
  const auto = numbering(song.sections);
  return buildDeck({
    order: song.order.map((entry) => entry.uid),
    sections: song.sections.map((s) => ({
      code: s.uid,
      label: displayLabel(s, auto),
      lines: textToSlides(s.text).flat(),
      slides: textToSlides(s.text),
    })),
  });
}

// ── Операції над секціями ────────────────────────────────────────────────────

const mapSection = (
  song: EditorSong,
  uid: string,
  fn: (s: EditorSection) => EditorSection,
): EditorSong => ({
  ...song,
  sections: song.sections.map((s) => (s.uid === uid ? fn(s) : s)),
});

export const setSectionText = (song: EditorSong, uid: string, text: string) =>
  mapSection(song, uid, (s) => ({ ...s, text }));

export const setSectionType = (song: EditorSong, uid: string, type: SectionType) =>
  mapSection(song, uid, (s) => ({ ...s, type }));

export const setSectionLabel = (song: EditorSong, uid: string, label: string) =>
  mapSection(song, uid, (s) => ({ ...s, label, customLabel: label.trim() !== '' }));

/** Нова секція додається і в кінець порядку. */
export function addSection(song: EditorSong, type: SectionType = 'VERSE'): EditorSong {
  const uid = newKey();
  return {
    ...song,
    sections: [...song.sections, { uid, type, label: '', customLabel: false, text: '' }],
    order: [...song.order, { key: newKey(), uid }],
  };
}

export function removeSection(song: EditorSong, uid: string): EditorSong {
  return {
    ...song,
    sections: song.sections.filter((s) => s.uid !== uid),
    order: song.order.filter((entry) => entry.uid !== uid),
  };
}

export function moveSection(song: EditorSong, uid: string, direction: -1 | 1): EditorSong {
  const index = song.sections.findIndex((s) => s.uid === uid);
  const target = index + direction;
  if (index === -1 || target < 0 || target >= song.sections.length) return song;
  const sections = [...song.sections];
  [sections[index], sections[target]] = [sections[target]!, sections[index]!];
  return { ...song, sections };
}

/** Злити секцію з наступною: текст об'єднується, у порядку лишається перша. */
export function mergeWithNext(song: EditorSong, uid: string): EditorSong {
  const index = song.sections.findIndex((s) => s.uid === uid);
  const current = song.sections[index];
  const next = song.sections[index + 1];
  if (!current || !next) return song;
  const merged: EditorSection = {
    ...current,
    text: [current.text.trim(), next.text.trim()].filter(Boolean).join('\n\n'),
    sourceLines: undefined,
  };
  return {
    ...song,
    sections: song.sections.flatMap((s) =>
      s.uid === uid ? [merged] : s.uid === next.uid ? [] : [s],
    ),
    order: song.order.filter((entry) => entry.uid !== next.uid),
  };
}

/**
 * Розділити секцію на дві в позиції курсора (межа — початок рядка з курсором).
 * Нова секція стає в порядку одразу після кожного входження вихідної.
 */
export function splitSectionAt(song: EditorSong, uid: string, cursor: number): EditorSong {
  const index = song.sections.findIndex((s) => s.uid === uid);
  const current = song.sections[index];
  if (!current) return song;
  const lineStart = current.text.lastIndexOf('\n', Math.max(0, cursor - 1)) + 1;
  const head = current.text.slice(0, lineStart).trim();
  const tail = current.text.slice(lineStart).trim();
  if (!head || !tail) return song;

  const added: EditorSection = {
    uid: newKey(),
    type: current.type,
    label: '',
    customLabel: false,
    text: tail,
  };
  const sections = [...song.sections];
  sections.splice(index, 1, { ...current, text: head, sourceLines: undefined }, added);
  return {
    ...song,
    sections,
    order: song.order.flatMap((entry) =>
      entry.uid === uid ? [entry, { key: newKey(), uid: added.uid }] : [entry],
    ),
  };
}

/** Перерахувати слайди всіх секцій з новими maxLines / maxChars. */
export function resplitAll(song: EditorSong, opts: SplitOptions): EditorSong {
  return {
    ...song,
    sections: song.sections.map((s) => {
      const flat = textToSlides(s.text).flat();
      const lines = s.sourceLines && words(s.sourceLines) === words(flat) ? s.sourceLines : flat;
      return { ...s, text: slidesToText(splitSection(lines, opts)) };
    }),
  };
}

// ── Порядок виконання ────────────────────────────────────────────────────────

export const appendToOrder = (song: EditorSong, uid: string): EditorSong => ({
  ...song,
  order: [...song.order, { key: newKey(), uid }],
});

export const removeFromOrder = (song: EditorSong, key: string): EditorSong => ({
  ...song,
  order: song.order.filter((entry) => entry.key !== key),
});

export function moveInOrder(song: EditorSong, from: number, to: number): EditorSong {
  if (from === to || from < 0 || to < 0 || from >= song.order.length || to >= song.order.length)
    return song;
  const order = [...song.order];
  const [entry] = order.splice(from, 1);
  order.splice(to, 0, entry!);
  return { ...song, order };
}
