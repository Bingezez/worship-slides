import { z } from 'zod';
import type { AudioPatch, AudioProgress } from './schemas/audio';
import type { ExportProgress, ImportProgress } from './schemas/jobs';
import {
  LiveModeZ,
  RoomRoleZ,
  type VideoPatch,
  type VideoProgress,
  type LiveDeck,
  type LiveState,
  type RoomPresence,
} from './schemas/live';
import type { SetlistMove } from './schemas/setlist';

// ── Payload-и подій client → server (валідуються на сервері) ─────────────────

export const RoomJoinZ = z.object({
  roomId: z.string().trim().toUpperCase().min(4).max(12),
  role: RoomRoleZ,
  /** Одноразовий токен з QR-коду (для remote без логіна). */
  token: z.string().optional(),
});
export type RoomJoin = z.infer<typeof RoomJoinZ>;

export const ControlLoadZ = z.object({
  setlistId: z.string().min(1),
  /** «Почати показ»: стати на перший (стартовий) слайд, навіть якщо сетліст уже був відкритий. */
  restart: z.boolean().optional(),
});
export const ControlGotoZ = z.object({ itemId: z.string().min(1), slideIndex: z.number().int() });
export const ControlModeZ = z.object({ mode: LiveModeZ });
export const ControlThemeZ = z.object({ themeId: z.string().nullable() });
export const ControlTextScaleZ = z.object({ value: z.number().min(0.1).max(10) });

export type Ack = { ok: true } | { ok: false; error: string };
export type AckFn = (res: Ack) => void;

export type FullState = { state: LiveState; deck: LiveDeck | null };

/** Події Socket.IO (розділ 9.3). */
export interface ClientToServerEvents {
  'room:join': (payload: RoomJoin, ack?: AckFn) => void;
  /** Пульт відкрив сетліст: сервер збирає деку і розсилає state:full. */
  'control:load': (payload: z.infer<typeof ControlLoadZ>, ack?: AckFn) => void;
  'control:goto': (payload: z.infer<typeof ControlGotoZ>) => void;
  'control:next': () => void;
  'control:prev': () => void;
  'control:mode': (payload: z.infer<typeof ControlModeZ>) => void;
  'control:theme': (payload: z.infer<typeof ControlThemeZ>) => void;
  /** Масштаб тексту під час показу (A− / A+). */
  'control:textScale': (payload: z.infer<typeof ControlTextScaleZ>) => void;
  /** Керування відео: пауза, перемотування, гучність, швидкість, повтор. */
  'control:video': (payload: VideoPatch) => void;
  /** Музика: пуск, пауза, перемотування, гучність, вибір треку. */
  'control:audio': (payload: AudioPatch) => void;
  /** Пересунути пункт програми під час показу (пульт і телефон). */
  'control:move': (payload: SetlistMove, ack?: AckFn) => void;
  'display:audio': (payload: AudioProgress) => void;
  /** Екран готовий (для індикатора «екран підключено»). */
  'display:ready': () => void;
  /** Екран повідомляє хід відтворення відео (пересилається пультам). */
  'display:progress': (payload: VideoProgress) => void;
}

export interface ServerToClientEvents {
  'state:full': (payload: FullState) => void;
  'state:update': (payload: LiveState) => void;
  'room:presence': (payload: RoomPresence) => void;
  'video:progress': (payload: VideoProgress) => void;
  'audio:progress': (payload: AudioProgress) => void;
  'import:progress': (payload: ImportProgress) => void;
  'export:progress': (payload: ExportProgress) => void;
}

/** Назва каналу BroadcastChannel — фолбек, коли пульт і екран на одному ноутбуці. */
export const broadcastChannelName = (roomCode: string) =>
  `worship-slides:${roomCode.toUpperCase()}`;
