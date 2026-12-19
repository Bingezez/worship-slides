import { z } from 'zod';

export const SECTION_TYPES = [
  'VERSE',
  'CHORUS',
  'PRE_CHORUS',
  'BRIDGE',
  'INTRO',
  'OUTRO',
  'TAG',
  'OTHER',
] as const;
export const SectionTypeZ = z.enum(SECTION_TYPES);
export type SectionType = z.infer<typeof SectionTypeZ>;

/** Українські назви типів секцій. */
export const SECTION_LABELS: Record<SectionType, string> = {
  VERSE: 'Куплет',
  CHORUS: 'Приспів',
  PRE_CHORUS: 'Передприспів',
  BRIDGE: 'Бридж',
  INTRO: 'Вступ',
  OUTRO: 'Закінчення',
  TAG: 'Тег',
  OTHER: 'Інше',
};

export const SECTION_CODE_PREFIX: Record<SectionType, string> = {
  VERSE: 'V',
  CHORUS: 'C',
  PRE_CHORUS: 'PC',
  BRIDGE: 'B',
  INTRO: 'I',
  OUTRO: 'O',
  TAG: 'T',
  OTHER: 'X',
};

/** Код секції: куплети завжди нумеруються (V1, V2), решта — лише починаючи з другої (C, C2). */
export function makeSectionCode(type: SectionType, n: number): string {
  const prefix = SECTION_CODE_PREFIX[type];
  return type === 'VERSE' || n > 1 ? `${prefix}${n}` : prefix;
}

export function makeSectionLabel(type: SectionType, n: number): string {
  const label = SECTION_LABELS[type];
  return type === 'VERSE' || n > 1 ? `${label} ${n}` : label;
}

// ── Результат ШІ-парсингу (розділ 7.1 архітектури) ───────────────────────────

export const ParsedSectionZ = z.object({
  code: z.string().min(1), // "V1", "C", "B"
  type: SectionTypeZ,
  label: z.string().min(1), // "Куплет 1"
  lines: z.array(z.string()).min(1),
});
export type ParsedSection = z.infer<typeof ParsedSectionZ>;

export const ParsedSongZ = z.object({
  title: z.string(),
  author: z.string().nullable(),
  key: z.string().nullable(),
  /** Темп, BPM (якщо сайт його вказує). */
  tempo: z.number().int().nullable().optional(),
  /** Посилання на відео (YouTube тощо). */
  videoUrl: z.string().nullable().optional(),
  language: z.string(), // "uk" | "ru" | "en" ...
  sections: z.array(ParsedSectionZ).min(1),
  order: z.array(z.string()).min(1),
  confidence: z.number().min(0).max(1),
  warnings: z.array(z.string()), // "секції не підписані, визначено евристично"
});
export type ParsedSong = z.infer<typeof ParsedSongZ>;

// ── Пісня в API ──────────────────────────────────────────────────────────────

export const SlidesZ = z.array(z.array(z.string()));

export const SectionInputZ = z.object({
  code: z.string().trim().min(1).max(12),
  type: SectionTypeZ,
  label: z.string().trim().min(1).max(60),
  lines: z.array(z.string()).min(1),
  /** Готове розбиття на слайди; якщо не передано — рахується на сервері. */
  slides: SlidesZ.optional(),
});
export type SectionInput = z.infer<typeof SectionInputZ>;

const SongFieldsZ = z.object({
  title: z.string().trim().min(1, 'Вкажіть назву').max(200),
  author: z.string().trim().max(200).nullable(),
  key: z.string().trim().max(12).nullable(),
  tempo: z.number().int().min(20).max(400).nullable(),
  videoUrl: z.string().trim().max(2000).nullable(),
  language: z.string().trim().min(2).max(8),
  sourceUrl: z.string().trim().max(2000).nullable(),
  ccliNumber: z.string().trim().max(40).nullable(),
  order: z.array(z.string()),
  sections: z.array(SectionInputZ).min(1, 'Потрібна хоча б одна секція'),
  themeId: z.string().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30),
  /** Акорди: { ключ рядка слів → акорди над ним }. */
  chords: z.record(z.string(), z.string().max(200)).nullable(),
});

function checkSong(
  song: { sections?: SectionInput[]; order?: string[] },
  ctx: z.RefinementCtx,
): void {
  if (!song.sections) return;
  const codes = new Set<string>();
  for (const [i, section] of song.sections.entries()) {
    if (codes.has(section.code)) {
      ctx.addIssue({
        code: 'custom',
        path: ['sections', i, 'code'],
        message: `Код секції «${section.code}» повторюється`,
      });
    }
    codes.add(section.code);
  }
  for (const [i, code] of (song.order ?? []).entries()) {
    if (!codes.has(code)) {
      ctx.addIssue({
        code: 'custom',
        path: ['order', i],
        message: `У порядку є невідома секція «${code}»`,
      });
    }
  }
}

export const SongCreateZ = SongFieldsZ.partial()
  .required({ title: true, sections: true })
  .superRefine(checkSong);
export type SongCreate = z.infer<typeof SongCreateZ>;

export const SongUpdateZ = SongFieldsZ.partial().superRefine((song, ctx) => {
  // order можна міняти окремо від секцій — тоді перевірку робить сервер.
  if (song.sections) checkSong(song, ctx);
});
export type SongUpdate = z.infer<typeof SongUpdateZ>;

export const SectionZ = z.object({
  id: z.string(),
  code: z.string(),
  type: SectionTypeZ,
  label: z.string(),
  lines: z.array(z.string()),
  slides: SlidesZ,
  position: z.number().int(),
});
export type Section = z.infer<typeof SectionZ>;

export const SongZ = z.object({
  id: z.string(),
  title: z.string(),
  author: z.string().nullable(),
  key: z.string().nullable(),
  tempo: z.number().int().nullable(),
  videoUrl: z.string().nullable(),
  language: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  ccliNumber: z.string().nullable(),
  order: z.array(z.string()),
  sections: z.array(SectionZ),
  themeId: z.string().nullable(),
  tags: z.array(z.string()),
  /** Чи є в пісні акорди (показуються на екрані для співаків). */
  hasChords: z.boolean().default(false),
  /** Акорди: { ключ рядка слів → акорди над ним }. */
  chords: z.record(z.string(), z.string()).nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Song = z.infer<typeof SongZ>;

export const SongListItemZ = z.object({
  id: z.string(),
  title: z.string(),
  author: z.string().nullable(),
  key: z.string().nullable(),
  tags: z.array(z.string()),
  firstLine: z.string().nullable(),
  slideCount: z.number().int(),
  updatedAt: z.string(),
});
export type SongListItem = z.infer<typeof SongListItemZ>;

export const SongListZ = z.object({
  items: z.array(SongListItemZ),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  tags: z.array(z.string()),
});
export type SongList = z.infer<typeof SongListZ>;

export const ResplitZ = z.object({
  maxLines: z.number().int().min(1).max(10),
  maxChars: z.number().int().min(10).max(120),
});
export type Resplit = z.infer<typeof ResplitZ>;
