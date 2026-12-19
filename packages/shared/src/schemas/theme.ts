import { z } from 'zod';

export const MediaTypeZ = z.enum(['IMAGE', 'VIDEO', 'AUDIO']);
export type MediaType = z.infer<typeof MediaTypeZ>;

export const MediaZ = z.object({
  id: z.string(),
  type: MediaTypeZ,
  name: z.string(),
  url: z.string(),
  thumbUrl: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  size: z.number().int(),
  /** AUDIO: тривалість (с) і рівні для хвилі. */
  /** Збережено в наборі логотипів. */
  isLogo: z.boolean().default(false),
  duration: z.number().nullable().default(null),
  peaks: z.array(z.number()).nullable().default(null),
  createdAt: z.string(),
});
export type Media = z.infer<typeof MediaZ>;

/** Скорочене посилання на медіа всередині теми. */
export const MediaRefZ = MediaZ.pick({ id: true, type: true, url: true, thumbUrl: true });
export type MediaRef = z.infer<typeof MediaRefZ>;

/** Полотно слайда: фіксовані 1920×1080, масштабується під контейнер (розділ 8.2). */
export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;
/** Поля текстового блоку, px. Однакові на екрані, у PDF та PPTX. */
export const SLIDE_PADDING_X = 120;
export const SLIDE_PADDING_Y = 80;
/** Нижня межа auto-fit: менше шрифт не зменшується. */
export const MIN_FONT_SIZE = 36;

const HexColorZ = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Колір у форматі #RRGGBB');

/** Шрифти, вбудовані у застосунок (працюють без інтернету, мають кирилицю). */
export const THEME_FONTS = [
  'Montserrat',
  'Inter',
  'Open Sans',
  'Oswald',
  'Noto Serif',
  'Playfair Display',
] as const;

export const ThemeFieldsZ = z.object({
  name: z.string().trim().min(1, 'Вкажіть назву').max(80),
  fontFamily: z.string().trim().min(1).max(80),
  fontSize: z.number().int().min(24).max(200),
  fontWeight: z.number().int().min(100).max(900),
  textColor: HexColorZ,
  textShadow: z.boolean(),
  textAlign: z.enum(['left', 'center', 'right']),
  vAlign: z.enum(['top', 'middle', 'bottom']),
  uppercase: z.boolean(),
  maxLines: z.number().int().min(1).max(10),
  maxChars: z.number().int().min(10).max(120),
  lineHeight: z.number().min(0.9).max(2),
  bgColor: HexColorZ,
  bgMediaId: z.string().nullable(),
  bgOverlay: z.number().min(0).max(1), // затемнення 0..1
  bgBlur: z.number().int().min(0).max(40),
  /** Фон-медіа: заповнити слайд (cover) чи вмістити цілком (contain, з полями кольору фону). */
  bgFit: z.enum(['cover', 'contain']),
  transitionMs: z.number().int().min(0).max(2000), // 0 = без переходу
  // ── Розкладка тексту ──
  /** Поля текстового блоку, px полотна 1920×1080. */
  paddingX: z.number().int().min(0).max(400),
  paddingY: z.number().int().min(0).max(300),
  /** Ширина текстового блоку, % від ширини між полями. */
  textWidth: z.number().int().min(30).max(100),
  /** Напівпрозора підкладка під текстом, 0..1 (0 = немає). */
  plate: z.number().min(0).max(1),
  /** Обведення літер, px (0 = немає). */
  textStroke: z.number().int().min(0).max(8),
  /** Міжлітерний інтервал, em. */
  letterSpacing: z.number().min(-0.05).max(0.3),
});
export type ThemeFields = z.infer<typeof ThemeFieldsZ>;

export const DEFAULT_THEME: ThemeFields = {
  name: 'Стандартна',
  fontFamily: 'Montserrat',
  fontSize: 64,
  fontWeight: 700,
  textColor: '#FFFFFF',
  textShadow: true,
  textAlign: 'center',
  vAlign: 'middle',
  uppercase: false,
  maxLines: 4,
  maxChars: 40,
  lineHeight: 1.25,
  bgColor: '#000000',
  bgMediaId: null,
  bgOverlay: 0.4,
  bgBlur: 0,
  bgFit: 'cover',
  transitionMs: 200,
  paddingX: SLIDE_PADDING_X,
  paddingY: SLIDE_PADDING_Y,
  textWidth: 100,
  plate: 0,
  textStroke: 0,
  letterSpacing: 0,
};

export const ThemeCreateZ = ThemeFieldsZ.partial().required({ name: true });
export type ThemeCreate = z.infer<typeof ThemeCreateZ>;
export const ThemeUpdateZ = ThemeFieldsZ.partial();
export type ThemeUpdate = z.infer<typeof ThemeUpdateZ>;

/**
 * Стиль окремого елемента служіння поверх теми: будь-яке поле теми, крім назви й параметрів
 * розбиття на слайди. `bgMediaId: null` = без фону-медіа навіть якщо він є в темі.
 */
export const ThemeOverrideZ = ThemeFieldsZ.omit({
  name: true,
  maxLines: true,
  maxChars: true,
  transitionMs: true,
}).partial();
export type ThemeOverride = z.infer<typeof ThemeOverrideZ>;

export const ThemeZ = ThemeFieldsZ.extend({
  id: z.string(),
  bgMedia: MediaRefZ.nullable(),
});
export type Theme = z.infer<typeof ThemeZ>;

/** Стиль елемента в деці: bgMediaId уже перетворено на посилання на медіа. */
export const ItemStyleZ = ThemeOverrideZ.extend({ bgMedia: MediaRefZ.nullable().optional() });
export type ItemStyle = z.infer<typeof ItemStyleZ>;

/** Тема елемента = тема + стиль елемента (лише задані поля). */
export function applyItemStyle(theme: Theme, style: ItemStyle | null | undefined): Theme {
  if (!style) return theme;
  const out: Theme = { ...theme };
  for (const [key, value] of Object.entries(style)) {
    if (value !== undefined && key !== 'bgMedia') (out as Record<string, unknown>)[key] = value;
  }
  if ('bgMediaId' in style && style.bgMediaId !== undefined) out.bgMedia = style.bgMedia ?? null;
  return out;
}

/** Тема на випадок, коли в команді ще немає жодної. */
export const FALLBACK_THEME: Theme = { ...DEFAULT_THEME, id: 'fallback', bgMedia: null };

// ── Завантаження медіа ───────────────────────────────────────────────────────

export const UPLOAD_KINDS = ['image', 'video', 'audio', 'thumb', 'presentation', 'import'] as const;
export const UploadKindZ = z.enum(UPLOAD_KINDS);
export type UploadKind = z.infer<typeof UploadKindZ>;

const MB = 1024 * 1024;
/** Ліміти розміру та дозволені MIME (розділ 13.2). */
export const UPLOAD_RULES: Record<UploadKind, { maxBytes: number; mimes: string[] }> = {
  image: { maxBytes: 20 * MB, mimes: ['image/jpeg', 'image/png', 'image/webp'] },
  video: { maxBytes: 200 * MB, mimes: ['video/mp4', 'video/webm'] },
  audio: {
    maxBytes: 200 * MB,
    mimes: ['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg'],
  },
  thumb: { maxBytes: 2 * MB, mimes: ['image/jpeg', 'image/png', 'image/webp'] },
  presentation: {
    maxBytes: 50 * MB,
    mimes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ],
  },
  import: {
    maxBytes: 20 * MB,
    mimes: [
      'text/plain',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ],
  },
};

export const UploadUrlRequestZ = z.object({
  kind: UploadKindZ,
  fileName: z.string().trim().min(1).max(200),
  mime: z.string().trim().min(1).max(120),
  size: z.number().int().positive(),
});
export type UploadUrlRequest = z.infer<typeof UploadUrlRequestZ>;

export const UploadUrlResponseZ = z.object({
  /** Куди робити PUT (відносно origin API). */
  uploadUrl: z.string(),
  key: z.string(),
});
export type UploadUrlResponse = z.infer<typeof UploadUrlResponseZ>;

export const MediaCreateZ = z.object({
  key: z.string().min(1),
  thumbKey: z.string().min(1).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  isLogo: z.boolean().optional(),
  duration: z.number().positive().nullable().optional(),
  peaks: z.array(z.number().min(0).max(1)).max(1000).nullable().optional(),
});
export const MediaUpdateZ = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  isLogo: z.boolean().optional(),
});
export type MediaUpdate = z.infer<typeof MediaUpdateZ>;
export type MediaCreate = z.infer<typeof MediaCreateZ>;
