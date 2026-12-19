import { z } from 'zod';
import { AudioPlaybackZ, DEFAULT_AUDIO, LiveAudioZ, StageOptionsZ } from './audio';
import { ItemTypeZ } from './setlist';
import { ItemStyleZ, ThemeZ } from './theme';

export const LIVE_MODES = ['SLIDE', 'BLACK', 'LOGO', 'CLEAR_TEXT', 'SPLASH'] as const;
export const LiveModeZ = z.enum(LIVE_MODES);
export type LiveMode = z.infer<typeof LiveModeZ>;

/**
 * Відтворення відео на екрані. Гучність, швидкість і повтор — звичайні поля;
 * перемотування — це seekTo + збільшений seq (екран перемотує, коли seq змінився).
 */
export const VideoPlaybackZ = z.object({
  playing: z.boolean(),
  seekTo: z.number().min(0).nullable(),
  seq: z.number().int().min(0),
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
  rate: z.number().min(0.25).max(4),
  loop: z.boolean(),
});
export type VideoPlayback = z.infer<typeof VideoPlaybackZ>;

export const DEFAULT_VIDEO: VideoPlayback = {
  playing: true,
  seekTo: 0,
  seq: 0,
  volume: 1,
  muted: false,
  rate: 1,
  loop: false,
};

/** Зміна параметрів відтворення з пульта. */
export const VideoPatchZ = VideoPlaybackZ.omit({ seq: true }).partial();
export type VideoPatch = z.infer<typeof VideoPatchZ>;

export const VIDEO_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** Що екран повідомляє пульту про хід відтворення. */
export const VideoProgressZ = z.object({
  time: z.number().min(0),
  duration: z.number().min(0),
  paused: z.boolean(),
  /** Браузер заборонив звук до першого кліку на сторінці екрана — відео грає без звуку. */
  soundBlocked: z.boolean(),
});
export type VideoProgress = z.infer<typeof VideoProgressZ>;

/** Стан кімнати (розділ 9.2). Сервер — джерело правди. */
export const TEXT_SCALE_MIN = 0.5;
export const TEXT_SCALE_MAX = 2;
export const TEXT_SCALE_STEP = 0.1;

export const LiveStateZ = z.object({
  setlistId: z.string().nullable(),
  itemId: z.string().nullable(), // поточний елемент сетліста
  slideIndex: z.number().int().min(0),
  mode: LiveModeZ,
  /** Тема, вибрана на пульті для всього показу; null = тема елемента. */
  themeId: z.string().nullable(),
  /** Відтворення відео (для слайдів-відео). */
  video: VideoPlaybackZ.default(DEFAULT_VIDEO),
  /** Музика: грає незалежно від слайдів. */
  audio: AudioPlaybackZ.default(DEFAULT_AUDIO),
  /** Масштаб тексту, змінений з пульта під час показу (1 = як у темі). */
  textScale: z.number().min(TEXT_SCALE_MIN).max(TEXT_SCALE_MAX).default(1),
  version: z.number().int().min(0), // інкремент на кожну зміну
});
export type LiveState = z.infer<typeof LiveStateZ>;

export const INITIAL_LIVE_STATE: LiveState = {
  setlistId: null,
  itemId: null,
  slideIndex: 0,
  mode: 'SLIDE',
  themeId: null,
  video: DEFAULT_VIDEO,
  audio: DEFAULT_AUDIO,
  textScale: 1,
  version: 0,
};

export const LiveSlideZ = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('lyrics'),
    lines: z.array(z.string()),
    sectionCode: z.string(),
    sectionLabel: z.string(),
    isFirstOfSection: z.boolean(),
    /** Акорди над кожним рядком (для екрана співаків); '' — немає. */
    chords: z.array(z.string()).optional(),
    /** Дрібний рядок унизу (ліцензія CCLI на останньому слайді). */
    footer: z.string().nullable().optional(),
  }),
  z.object({ kind: z.literal('text'), lines: z.array(z.string()) }),
  /** Стартовий (титульний) слайд показу: логотип, назва, підзаголовок. */
  z.object({
    kind: z.literal('title'),
    title: z.string(),
    subtitle: z.string().nullable(),
    logoUrl: z.string().nullable(),
  }),
  z.object({ kind: z.literal('image'), url: z.string() }), // сторінка презентації
  /** Писання: вірші з номерами та підпис-посилання («Івана 3:16-18 · Огієнко»). */
  z.object({
    kind: z.literal('scripture'),
    verses: z.array(z.object({ n: z.number().int(), text: z.string() })),
    reference: z.string(),
  }),
  /** Зворотний відлік до моменту `until` (ISO); після нього — `finished`. */
  z.object({
    kind: z.literal('countdown'),
    until: z.string(),
    title: z.string(),
    finished: z.string(),
  }),
  /** Відеоролик: грає зі звуком, без повтору; у прев'ю та експорті — кадр-постер. */
  z.object({
    kind: z.literal('video'),
    url: z.string(),
    posterUrl: z.string().nullable(),
    name: z.string(),
    /** Відео грає прямо з YouTube (url тоді порожній). */
    youtubeId: z.string().nullable().optional(),
    /** З якої секунди починати. */
    start: z.number().optional(),
  }),
  z.object({ kind: z.literal('blank') }),
]);
export type LiveSlide = z.infer<typeof LiveSlideZ>;

export const LiveItemZ = z.object({
  id: z.string(),
  type: ItemTypeZ,
  /** Пісня з бібліотеки (для швидкого виправлення тексту з пульта). */
  songId: z.string().nullable().optional(),
  title: z.string(),
  subtitle: z.string().nullable(),
  /** Тема елемента з урахуванням пріоритету: елемент → пісня. null = тема команди. */
  themeId: z.string().nullable(),
  /** Стиль елемента поверх теми. */
  style: ItemStyleZ.nullable().optional(),
  /** Для екрана співаків: підказки, картинка з нотами, тональність і темп пісні. */
  stage: z
    .object({
      notes: z.string(),
      imageUrl: z.string().nullable(),
      key: z.string().nullable(),
      tempo: z.number().nullable(),
    })
    .nullable()
    .optional(),
  /** Музика, що стартує на цьому пункті. */
  audio: LiveAudioZ.nullable().optional(),
  slides: z.array(LiveSlideZ),
});
export type LiveItem = z.infer<typeof LiveItemZ>;

/** Усе, що потрібно пульту й екрану для показу сетліста (у тому числі офлайн). */
export const LiveDeckZ = z.object({
  setlistId: z.string(),
  name: z.string(),
  items: z.array(LiveItemZ),
  themes: z.record(z.string(), ThemeZ),
  defaultThemeId: z.string().nullable(),
  logoUrl: z.string().nullable(),
  /** Заставка: перша картинка вступу, яку можна показати будь-коли. */
  splashUrl: z.string().nullable().optional(),
  /** Налаштування екрана для співаків. */
  stage: StageOptionsZ.optional(),
  builtAt: z.number(),
});
export type LiveDeck = z.infer<typeof LiveDeckZ>;

export const RoomRoleZ = z.enum(['control', 'display', 'remote', 'stage']);
export type RoomRole = z.infer<typeof RoomRoleZ>;

export const RoomPresenceZ = z.object({
  displays: z.number().int(),
  controls: z.number().int(),
  remotes: z.number().int(),
  /** Екрани для співаків. */
  stages: z.number().int().default(0),
});
export type RoomPresence = z.infer<typeof RoomPresenceZ>;

export const RemoteTokenZ = z.object({
  token: z.string(),
  roomCode: z.string(),
  expiresAt: z.string(),
  /** Адреси цього комп'ютера в локальній мережі — для QR-коду, коли пульт відкрито на localhost. */
  lanHosts: z.array(z.string()),
});
export type RemoteToken = z.infer<typeof RemoteTokenZ>;
