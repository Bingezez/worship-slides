import { z } from 'zod';
import { ParsedSongZ, SlidesZ, ParsedSectionZ } from './song';
import { PresentationZ } from './setlist';

export const IMPORT_STATUSES = ['queued', 'fetching', 'cleaning', 'ai', 'done', 'failed'] as const;
export const ImportStatusZ = z.enum(IMPORT_STATUSES);
export type ImportStatus = z.infer<typeof ImportStatusZ>;

/** Швидкий імпорт: пісня зберігається в бібліотеку одразу, без кроку рев'ю. */
export const AutoSaveZ = z.object({ tags: z.array(z.string().trim().min(1).max(40)).max(10) });
export type AutoSave = z.infer<typeof AutoSaveZ>;
export const ImportUrlZ = z.object({
  url: z.string().trim().url('Некоректне посилання').max(2000),
  autoSave: AutoSaveZ.optional(),
});
export const ImportTextZ = z.object({
  text: z.string().trim().min(10, 'Текст закороткий').max(60_000),
  autoSave: AutoSaveZ.optional(),
});
/** Файл спершу завантажується через /media/upload-url (kind: import), сюди передається ключ. */
export const ImportFileZ = z.object({
  key: z.string().min(1),
  fileName: z.string().min(1).max(200),
  autoSave: AutoSaveZ.optional(),
});
export const ImportPresentationZ = z.object({
  key: z.string().min(1),
  fileName: z.string().min(1).max(200),
});

/** ParsedSong + готове розбиття кожної секції на слайди. */
export const ImportedSongZ = ParsedSongZ.extend({
  sections: z.array(ParsedSectionZ.extend({ slides: SlidesZ })).min(1),
  sourceUrl: z.string().nullable(),
  /** true — розмітку зробив ШІ, false — евристичний парсер. */
  usedAi: z.boolean(),
  /** Акорди з джерела: { ключ рядка слів → акорди над ним }. */
  chords: z.record(z.string(), z.string()).optional(),
  /** id пісні, якщо її збережено одразу (швидкий імпорт). */
  songId: z.string().nullable().optional(),
});
export type ImportedSong = z.infer<typeof ImportedSongZ>;

/** Сторінка-добірка (плейлист, альбом, виконавець): перелік пісень для масового імпорту. */
export const CollectionSongZ = z.object({
  url: z.string(),
  title: z.string(),
  author: z.string().nullable(),
});
export const CollectionResultZ = z.object({
  kind: z.literal('collection'),
  name: z.string(),
  sourceUrl: z.string(),
  songs: z.array(CollectionSongZ),
});
export type CollectionResult = z.infer<typeof CollectionResultZ>;

/** Масовий імпорт: пісні зберігаються в бібліотеку одразу, без кроку рев'ю. */
export const ImportBatchZ = z.object({
  /** id завершеного завдання-добірки, з якого взято посилання. */
  collectionJobId: z.string().min(1),
  urls: z.array(z.string().url()).min(1).max(100),
  /** Створити сетліст із цих пісень (null = не створювати). */
  setlistName: z.string().trim().min(1).max(200).nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10),
});
export type ImportBatch = z.infer<typeof ImportBatchZ>;

export const BatchItemZ = z.object({
  url: z.string(),
  title: z.string(),
  /** done — імпортовано, exists — така пісня вже була в бібліотеці, failed — помилка. */
  status: z.enum(['done', 'exists', 'failed']),
  songId: z.string().nullable(),
  error: z.string().nullable(),
  warnings: z.array(z.string()),
  usedAi: z.boolean(),
});
export const BatchResultZ = z.object({
  kind: z.literal('batch'),
  setlistId: z.string().nullable(),
  items: z.array(BatchItemZ),
});
export type BatchResult = z.infer<typeof BatchResultZ>;

export const IMPORT_KINDS = [
  'song',
  'presentation',
  'collection',
  'batch',
  'bible',
  'audio',
  'video',
] as const;
export const ImportKindZ = z.enum(IMPORT_KINDS);
export type ImportKind = z.infer<typeof ImportKindZ>;

export const ImportAudioZ = z.object({ url: z.string().trim().min(1).max(2000) });
export const ImportVideoZ = z
  .object({
    url: z.string().trim().url('Некоректне посилання').max(2000).optional(),
    mediaId: z.string().min(1).optional(),
    /** Зробити темнішим, щоб краще читався текст. */
    dark: z.boolean().default(false),
  })
  .refine((v) => Boolean(v.url) !== Boolean(v.mediaId), 'Вкажіть посилання або відео');
export const VideoResultZ = z.object({ kind: z.literal('video'), mediaId: z.string() });
export const AudioResultZ = z.object({ kind: z.literal('audio'), mediaId: z.string() });

/** id відео з посилання YouTube; null — це не YouTube. */
export function youtubeId(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const id =
    host === 'youtu.be'
      ? url.pathname.slice(1)
      : host === 'youtube.com'
        ? (url.searchParams.get('v') ?? /^\/(?:shorts|live)\/([^/]+)/.exec(url.pathname)?.[1])
        : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Позначка часу з посилання YouTube (?t=1566s, 1h2m3s, start=90) у секундах. */
export function youtubeStart(raw: string): number {
  let value: string | null;
  try {
    const url = new URL(raw.trim());
    value = url.searchParams.get('t') ?? url.searchParams.get('start');
  } catch {
    return 0;
  }
  if (!value) return 0;
  if (/^\d+s?$/.test(value)) return parseInt(value, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/** id треку з посилання Spotify (лише окрема пісня). */
export function spotifyTrackId(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com') return null;
  return /^\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname)?.[1] ?? null;
}

export type AudioSource = { kind: 'youtube' | 'spotify'; id: string };
export function audioSource(raw: string): AudioSource | null {
  const yt = youtubeId(raw);
  if (yt) return { kind: 'youtube', id: yt };
  const sp = spotifyTrackId(raw);
  return sp ? { kind: 'spotify', id: sp } : null;
}

export const TelegramLinkZ = z.object({ code: z.string() });
export type TelegramLink = z.infer<typeof TelegramLinkZ>;
export const telegramLinkKey = (code: string) => `telegram:link:${code}`;

export const ImportJobZ = z.object({
  id: z.string(),
  kind: ImportKindZ,
  status: ImportStatusZ,
  result: z
    .union([
      ImportedSongZ,
      PresentationZ,
      CollectionResultZ,
      BatchResultZ,
      AudioResultZ,
      VideoResultZ,
    ])
    .nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
});
export type ImportJob = z.infer<typeof ImportJobZ>;

export const ImportProgressZ = z.object({
  jobId: z.string(),
  kind: ImportKindZ,
  status: ImportStatusZ,
  error: z.string().nullable().optional(),
  /** Для масового імпорту: скільки пісень оброблено. */
  progress: z.object({ done: z.number().int(), total: z.number().int() }).optional(),
});
export type ImportProgress = z.infer<typeof ImportProgressZ>;

export const JobIdZ = z.object({ jobId: z.string() });

// ── Експорт ──────────────────────────────────────────────────────────────────

export const ExportFormatZ = z.enum(['pptx', 'pdf']);
export type ExportFormat = z.infer<typeof ExportFormatZ>;
export const ExportRequestZ = z.object({ format: ExportFormatZ });

export const EXPORT_STATUSES = ['queued', 'rendering', 'done', 'failed'] as const;
export const ExportStatusZ = z.enum(EXPORT_STATUSES);
export type ExportStatus = z.infer<typeof ExportStatusZ>;

export const ExportJobZ = z.object({
  id: z.string(),
  format: ExportFormatZ,
  status: ExportStatusZ,
  fileName: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
});
export type ExportJob = z.infer<typeof ExportJobZ>;

export const ExportProgressZ = z.object({
  jobId: z.string(),
  status: ExportStatusZ,
  error: z.string().nullable().optional(),
});
export type ExportProgress = z.infer<typeof ExportProgressZ>;

// ── Контракти черг (API → worker) ────────────────────────────────────────────

export const QUEUES = {
  parseUrl: 'parse-url',
  aiStructure: 'ai-structure',
  exportPptx: 'export-pptx',
  exportPdf: 'export-pdf',
  importPresentation: 'import-presentation',
  importBatch: 'import-batch',
  bibleInstall: 'bible-install',
  importAudio: 'import-audio',
  importVideo: 'import-video',
} as const;

/** Встановлення перекладу Біблії: importJobId з input { translation }. */
export type BibleInstallJobData = { importJobId: string };

export type ParseUrlJobData = { importJobId: string };
export type AiStructureJobData = {
  importJobId: string;
  rawText: string;
  hints?: { title?: string; author?: string; key?: string; tempo?: number; videoUrl?: string };
  sourceUrl?: string | null;
};
export type ExportJobData = { exportJobId: string };
export type ImportPresentationJobData = { importJobId: string };
export type ImportVideoJobData = { importJobId: string };
export type ImportAudioJobData = { importJobId: string };
export type ImportBatchJobData = { importJobId: string };

/** Канал Redis pub/sub, яким worker передає події для сокетів. */
export const EVENTS_CHANNEL = 'ws:events';
export type WorkerEvent =
  | { teamId: string; event: 'import:progress'; payload: ImportProgress }
  | { teamId: string; event: 'export:progress'; payload: ExportProgress };
