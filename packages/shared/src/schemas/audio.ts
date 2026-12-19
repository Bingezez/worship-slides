import { z } from 'zod';

/** Музика елемента програми: що грає, який шматок, як голосно і до якого пункту. */
const YOUTUBE_ID = /^[\w-]{11}$/;

/** Відео YouTube, яке грає прямо з YouTube (без скачування). */
export const YoutubeRefZ = z.object({
  id: z.string().regex(YOUTUBE_ID),
  /** З якої секунди починати. */
  start: z.number().min(0).default(0),
});
export type YoutubeRef = z.infer<typeof YoutubeRefZ>;

export const YoutubeInfoZ = YoutubeRefZ.extend({ title: z.string() });
export type YoutubeInfo = z.infer<typeof YoutubeInfoZ>;

export const AudioCueZ = z.object({
  /** Трек із медіатеки; порожньо, якщо музика грає з YouTube. */
  mediaId: z.string(),
  /** Музика прямо з YouTube (без скачування). */
  youtubeId: z.string().regex(YOUTUBE_ID).nullable().default(null),
  /** Назва для списків, коли музика з YouTube. */
  name: z.string().max(200).default(''),
  /** Обрізка, секунди; end = null — до кінця файлу. */
  start: z.number().min(0).default(0),
  end: z.number().min(0).nullable().default(null),
  volume: z.number().min(0).max(1).default(1),
  loop: z.boolean().default(false),
  /** Плавна поява і згасання, секунди. */
  fadeIn: z.number().min(0).max(30).default(0),
  fadeOut: z.number().min(0).max(30).default(2),
  /** Запускати сам, щойно показ дійшов до пункту. */
  autoplay: z.boolean().default(true),
  /** На скількох пунктах грає (1 — лише тут); null — до кінця програми. */
  span: z.number().int().min(1).max(200).nullable().default(1),
});
export type AudioCue = z.infer<typeof AudioCueZ>;

export const defaultCue = (mediaId: string, extra: Partial<AudioCue> = {}): AudioCue => ({
  ...AudioCueZ.parse({ mediaId }),
  ...extra,
});

/** Музика в деці показу: cue + адреса файлу. */
export const LiveAudioZ = AudioCueZ.extend({
  /** Адреса файлу; порожня, якщо музика з YouTube. */
  url: z.string(),
  name: z.string(),
  duration: z.number().nullable(),
});
export type LiveAudio = z.infer<typeof LiveAudioZ>;

/** Стан музичного плеєра: який пункт звучить. Не залежить від слайда на екрані. */
export const AudioPlaybackZ = z.object({
  itemId: z.string().nullable(),
  playing: z.boolean(),
  /** Позиція від початку файлу; null — не перемотувати. Діє, коли змінився seq. */
  seekTo: z.number().min(0).nullable(),
  seq: z.number().int().min(0),
  /** Загальна гучність з пульта. */
  volume: z.number().min(0).max(1),
});
export type AudioPlayback = z.infer<typeof AudioPlaybackZ>;

export const DEFAULT_AUDIO: AudioPlayback = {
  itemId: null,
  playing: false,
  seekTo: null,
  seq: 0,
  volume: 1,
};

export const AudioPatchZ = AudioPlaybackZ.omit({ seq: true }).partial();
export type AudioPatch = z.infer<typeof AudioPatchZ>;

/** Що екран повідомляє про музику. */
export const AudioProgressZ = z.object({
  itemId: z.string(),
  time: z.number().min(0),
  duration: z.number().min(0),
  paused: z.boolean(),
  ended: z.boolean(),
  soundBlocked: z.boolean(),
  error: z.boolean(),
});
export type AudioProgress = z.infer<typeof AudioProgressZ>;

// ── Екран для співаків ───────────────────────────────────────────────────────

/** Що бачать співаки на своєму екрані (налаштування команди). */
export const StageOptionsZ = z.object({
  /** Показувати наступний слайд. */
  showNext: z.boolean().default(true),
  /** Показувати ноти й підказки пункту. */
  showNotes: z.boolean().default(true),
  showClock: z.boolean().default(true),
  /** Акорди над словами (якщо вони є в пісні). */
  showChords: z.boolean().default(true),
  /** Розмір тексту: 1 — звичайний. */
  textScale: z.number().min(0.6).max(1.6).default(1),
});
export type StageOptions = z.infer<typeof StageOptionsZ>;
export const DEFAULT_STAGE: StageOptions = StageOptionsZ.parse({});

/** Підказки пункту для співаків: текст (акорди, хто заспівує) і картинка з нотами. */
export const StageNotesZ = z.object({
  notes: z.string().max(4000).default(''),
  mediaId: z.string().nullable().default(null),
});
export type StageNotes = z.infer<typeof StageNotesZ>;

// ── Вступ програми ───────────────────────────────────────────────────────────

export const IntroBlockZ = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('title'),
    id: z.string(),
    title: z.string().max(200).default(''),
    subtitle: z.string().max(200).default(''),
    showLogo: z.boolean().default(true),
    /** Логотип саме цієї програми; null — звичайний. */
    logoMediaId: z.string().nullable().default(null),
  }),
  z.object({ type: z.literal('image'), id: z.string(), mediaId: z.string().min(1) }),
  /** Відлік до початку служіння (дата програми). */
  z.object({
    type: z.literal('countdown'),
    id: z.string(),
    title: z.string().max(200).default('До початку служіння'),
  }),
  z.object({ type: z.literal('text'), id: z.string(), text: z.string().max(2000).default('') }),
]);
export type IntroBlock = z.infer<typeof IntroBlockZ>;

export const SetlistIntroZ = z.object({
  blocks: z.array(IntroBlockZ).max(30),
  audio: AudioCueZ.nullable().default(null),
});
export type SetlistIntro = z.infer<typeof SetlistIntroZ>;
