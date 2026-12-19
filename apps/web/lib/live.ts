'use client';

/**
 * Клієнт кімнати показу (розділ 9).
 *
 * - Сервер — джерело правди: стан приходить подіями state:full / state:update.
 * - Пульт застосовує дії оптимістично тим самим редуктором, що й сервер.
 * - Офлайн-стійкість (9.4): якщо сервер недоступний, пульт керує екраном на тому ж
 *   комп'ютері через BroadcastChannel, а після відновлення зв'язку синхронізує сервер.
 * - Дека і стан кешуються в localStorage, тож перезавантаження без мережі не ламає показ.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  broadcastChannelName,
  INITIAL_LIVE_STATE,
  LiveDeckZ,
  LiveStateZ,
  reduceLive,
  type AudioProgress,
  type ClientToServerEvents,
  type ExportProgress,
  type FullState,
  type ImportProgress,
  type LiveAction,
  type LiveDeck,
  type LiveState,
  type RoomPresence,
  type RoomRole,
  type ServerToClientEvents,
  type VideoProgress,
} from '@ws/shared';
import { apiOrigin } from './config';
import type { KeyInfo } from './control-keys';

export type LiveSnapshot = {
  state: LiveState;
  deck: LiveDeck | null;
  presence: RoomPresence;
  /** Сокет підключено до сервера. */
  connected: boolean;
  /** Сервер прийняв нас у кімнату. */
  joined: boolean;
  /** Є екран: на сервері або в сусідній вкладці (BroadcastChannel). */
  displayOnline: boolean;
  /** Відкрито екран для співаків (на сервері або в сусідньому вікні). */
  stageOnline: boolean;
  /** Хід відтворення відео на екрані (для пульта). */
  videoProgress: VideoProgress | null;
  /** Хід музики на екрані. */
  audioProgress: AudioProgress | null;
  error: string | null;
};

type Options = {
  token?: string | null;
  setlistId?: string | null;
  /** «Почати показ»: стати на стартовий слайд (лише під час першого підключення). */
  restart?: boolean;
};
type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

type ChannelMessage =
  | { type: 'full'; state: LiveState; deck: LiveDeck | null }
  | { type: 'state'; state: LiveState }
  | { type: 'hello' }
  | { type: 'alive' }
  /** Екран для співаків: просить деку / повідомляє, що відкритий. */
  | { type: 'stage-hello' }
  | { type: 'stage-alive' }
  | { type: 'progress'; progress: VideoProgress }
  | { type: 'audio'; progress: AudioProgress }
  /** Клавіша, натиснута у вікні екрана (клікер), — для пульта на тому ж комп'ютері. */
  | { type: 'key'; key: KeyInfo };

const OPTIMISTIC_WINDOW_MS = 600;
const DISPLAY_HOLD_MS = 1500;
const ALIVE_INTERVAL_MS = 4000;

const cacheKey = (code: string) => `ws:live:${code}`;

/** Однаковий вміст стану (номер версії не враховується). */
export function sameContent(a: LiveState, b: LiveState): boolean {
  return (
    a.setlistId === b.setlistId &&
    a.itemId === b.itemId &&
    a.slideIndex === b.slideIndex &&
    a.mode === b.mode &&
    a.themeId === b.themeId &&
    a.textScale === b.textScale &&
    JSON.stringify(a.video) === JSON.stringify(b.video) &&
    JSON.stringify(a.audio) === JSON.stringify(b.audio)
  );
}

export function createSocket(): AppSocket {
  return io(apiOrigin(), {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    // Швидке відновлення після обриву: спроба не висить довше 5 с, пауза між спробами до 3 с.
    timeout: 5000,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
  });
}

export class LiveClient {
  private snapshot: LiveSnapshot = {
    state: INITIAL_LIVE_STATE,
    deck: null,
    presence: { displays: 0, controls: 0, remotes: 0, stages: 0 },
    connected: false,
    joined: false,
    displayOnline: false,
    stageOnline: false,
    videoProgress: null,
    audioProgress: null,
    error: null,
  };
  private readonly listeners = new Set<() => void>();
  private socket: AppSocket | null = null;
  private channel: BroadcastChannel | null = null;
  private timers: Array<ReturnType<typeof setTimeout>> = [];

  /**
   * Локальний стан ще не підтверджений сервером: пульт виконав дію (або екран отримав її
   * через BroadcastChannel), а відповідного state:update ще не було. Саме на цьому, а не на
   * прапорці «підключено», тримається офлайн-логіка: «тихо» обірване з'єднання сокет помічає
   * лише за десятки секунд.
   */
  private dirty = false;
  private lastLocalAt = 0;
  private pendingServer: LiveState | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private localDisplayAt = 0;
  private localStageAt = 0;

  private restartPending: boolean;
  private keyHandler: ((key: KeyInfo) => void) | null = null;

  constructor(
    readonly roomCode: string,
    readonly role: RoomRole,
    private readonly options: Options = {},
  ) {
    this.restartPending = Boolean(options.restart);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): LiveSnapshot => this.snapshot;

  private set(patch: Partial<LiveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    if (patch.state || patch.deck !== undefined) this.persist();
    if (patch.deck) precacheDeck(patch.deck);
    for (const listener of this.listeners) listener();
  }

  private get isController(): boolean {
    return this.role === 'control' || this.role === 'remote';
  }

  start(): void {
    this.restore();

    if (typeof BroadcastChannel !== 'undefined' && this.role !== 'remote') {
      this.channel = new BroadcastChannel(broadcastChannelName(this.roomCode));
      this.channel.onmessage = (event: MessageEvent<ChannelMessage>) => this.onChannel(event.data);
      if (this.role === 'display') {
        this.post({ type: 'hello' });
        this.timers.push(setInterval(() => this.post({ type: 'alive' }), ALIVE_INTERVAL_MS));
      } else if (this.role === 'stage') {
        this.post({ type: 'stage-hello' });
        this.timers.push(setInterval(() => this.post({ type: 'stage-alive' }), ALIVE_INTERVAL_MS));
      } else {
        this.timers.push(setInterval(() => this.refreshDisplayOnline(), ALIVE_INTERVAL_MS));
      }
    }

    const socket = createSocket();
    this.socket = socket;
    socket.on('connect', () => this.onConnect());
    socket.on('disconnect', () => this.set({ connected: false, joined: false }));
    socket.on('connect_error', () => this.set({ connected: false, joined: false }));
    socket.on('state:full', (full) => this.onFull(full));
    socket.on('state:update', (state) => this.onServerState(state));
    socket.on('video:progress', (videoProgress) => {
      if (this.isController) this.set({ videoProgress });
    });
    socket.on('audio:progress', (audioProgress) => {
      if (this.isController) this.set({ audioProgress });
    });
    socket.on('room:presence', (presence) => {
      this.set({ presence });
      this.refreshDisplayOnline();
    });
  }

  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.channel?.close();
    this.socket?.disconnect();
    this.socket = null;
    this.channel = null;
  }

  /** Екран повідомляє пультам хід відтворення відео (сервером і напряму в сусідню вкладку). */
  reportProgress(progress: VideoProgress): void {
    if (this.role !== 'display') return;
    this.post({ type: 'progress', progress });
    if (this.socket?.connected && this.snapshot.joined)
      this.socket.emit('display:progress', progress);
  }

  reportAudio(progress: AudioProgress): void {
    if (this.role !== 'display') return;
    this.post({ type: 'audio', progress });
    if (this.socket?.connected && this.snapshot.joined) this.socket.emit('display:audio', progress);
  }

  /**
   * Клавіша клікера, натиснута у вікні екрана: після відкриття показу фокус лишається в
   * повноекранному вікні, тож екран передає клавіші пульту в сусідній вкладці.
   */
  forwardKey(key: KeyInfo): void {
    if (!this.isController) this.post({ type: 'key', key });
  }

  /** Пульт: обробник клавіш, переданих з екрана. */
  setKeyHandler(handler: ((key: KeyInfo) => void) | null): void {
    this.keyHandler = handler;
  }

  /** Дія пульта: миттєво локально і в BroadcastChannel, потім на сервер. */
  dispatch(action: LiveAction): void {
    if (!this.isController) return;
    const next = reduceLive(this.snapshot.state, this.snapshot.deck, action);
    if (next === this.snapshot.state) return;
    this.dirty = true;
    this.lastLocalAt = Date.now();
    this.set({ state: next });
    this.post({ type: 'state', state: next });

    const socket = this.socket;
    if (!socket?.connected || !this.snapshot.joined) return; // сервер наздожене під час resync
    switch (action.type) {
      case 'next':
        socket.emit('control:next');
        break;
      case 'prev':
        socket.emit('control:prev');
        break;
      case 'mode':
        socket.emit('control:mode', { mode: action.mode });
        break;
      case 'theme':
        socket.emit('control:theme', { themeId: action.themeId });
        break;
      case 'textScale':
        socket.emit('control:textScale', { value: action.value });
        break;
      case 'video':
        socket.emit('control:video', action.patch);
        break;
      case 'audio':
        socket.emit('control:audio', action.patch);
        break;
      default:
        // goto, nextItem, prevItem — сервер отримує вже обчислену позицію
        // (і сам повертає режим SLIDE під час переходу)
        if (next.itemId)
          socket.emit('control:goto', { itemId: next.itemId, slideIndex: next.slideIndex });
    }
  }

  /**
   * Пересунути пункт програми одразу після afterId (null — на початок).
   * Потрібен зв'язок із сервером; повертає текст помилки або null.
   */
  move(itemId: string, afterId: string | null): Promise<string | null> {
    const socket = this.socket;
    if (!this.isController || !socket?.connected || !this.snapshot.joined)
      return Promise.resolve('Немає зв’язку із сервером');
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve('Сервер не відповів'), 6000);
      socket.emit('control:move', { itemId, afterId }, (res) => {
        clearTimeout(timer);
        resolve(res.ok ? null : res.error);
      });
    });
  }

  // ── сервер ────────────────────────────────────────────────────────────────

  private onConnect(): void {
    const socket = this.socket!;
    this.set({ connected: true, error: null });

    socket.emit(
      'room:join',
      { roomId: this.roomCode, role: this.role, token: this.options.token ?? undefined },
      (res) => {
        if (!res.ok) {
          this.set({ error: res.error, joined: false });
          return;
        }
        this.set({ joined: true });
        if (this.role === 'display') socket.emit('display:ready');
        if (this.role === 'control' && this.options.setlistId) {
          const restart = this.restartPending;
          this.restartPending = false; // після обриву зв'язку показ не перезапускається
          socket.emit('control:load', { setlistId: this.options.setlistId, restart }, (loaded) => {
            if (!loaded.ok) this.set({ error: loaded.error });
            else this.resync();
          });
        } else {
          this.resync();
        }
      },
    );
  }

  /** Після розриву доводимо сервер до локального стану пульта. */
  private resync(): void {
    if (!this.dirty || !this.isController || !this.socket?.connected) return;
    this.lastLocalAt = Date.now();
    const { state } = this.snapshot;
    if (state.itemId)
      this.socket.emit('control:goto', { itemId: state.itemId, slideIndex: state.slideIndex });
    this.socket.emit('control:mode', { mode: state.mode });
    this.socket.emit('control:theme', { themeId: state.themeId });
    this.socket.emit('control:textScale', { value: state.textScale });
    const { seq: _seq, seekTo: _seekTo, ...video } = state.video;
    this.socket.emit('control:video', video);
    this.socket.emit('control:audio', {
      itemId: state.audio.itemId,
      playing: state.audio.playing,
      volume: state.audio.volume,
    });
  }

  private onFull(full: FullState): void {
    if (this.snapshot.deck?.builtAt !== full.deck?.builtAt) {
      this.set({ deck: full.deck });
      if (this.isController)
        this.post({ type: 'full', state: this.snapshot.state, deck: full.deck });
    }
    this.onServerState(full.state);
  }

  private onServerState(state: LiveState): void {
    if (sameContent(state, this.snapshot.state)) {
      // Сервер підтвердив наш стан (або нічого не змінилося).
      this.dirty = false;
      this.clearPending();
      if (state.version !== this.snapshot.state.version) this.set({ state });
      return;
    }
    if (this.dirty) {
      // Сервер відстає від локального стану: не відкочуємо картинку назад, а чекаємо, доки він
      // наздожене. Якщо не наздожене (пульт закрили, діяв інший пульт) — правда за сервером.
      this.deferServerState(state);
      return;
    }
    this.clearPending();
    this.set({ state });
    if (this.isController) this.post({ type: 'state', state });
  }

  private clearPending(): void {
    this.pendingServer = null;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
  }

  private deferServerState(state: LiveState): void {
    const delay = this.isController ? OPTIMISTIC_WINDOW_MS : DISPLAY_HOLD_MS;
    this.pendingServer = state;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      const pending = this.pendingServer;
      if (!pending) return;
      if (Date.now() - this.lastLocalAt < delay) {
        this.deferServerState(pending); // оператор ще клацає — не заважаємо
        return;
      }
      this.pendingServer = null;
      this.dirty = false;
      this.set({ state: pending });
      if (this.isController) this.post({ type: 'state', state: pending });
    }, delay);
  }

  // ── BroadcastChannel ──────────────────────────────────────────────────────

  private post(message: ChannelMessage): void {
    try {
      this.channel?.postMessage(message);
    } catch {
      // канал закрито — не критично
    }
  }

  private onChannel(message: ChannelMessage): void {
    if (this.role === 'control') {
      if (message.type === 'progress') {
        this.set({ videoProgress: message.progress });
        return;
      }
      if (message.type === 'audio') {
        this.set({ audioProgress: message.progress });
        return;
      }
      if (message.type === 'key') {
        this.keyHandler?.(message.key);
        return;
      }
      if (message.type === 'stage-hello' || message.type === 'stage-alive') {
        this.localStageAt = Date.now();
        this.refreshDisplayOnline();
        if (message.type === 'stage-hello') {
          this.post({ type: 'full', state: this.snapshot.state, deck: this.snapshot.deck });
        }
        return;
      }
      if (message.type === 'hello' || message.type === 'alive') {
        this.localDisplayAt = Date.now();
        this.refreshDisplayOnline();
        if (message.type === 'hello') {
          this.post({ type: 'full', state: this.snapshot.state, deck: this.snapshot.deck });
        }
      }
      return;
    }
    // Екран застосовує стан пульта з того ж комп'ютера одразу — це швидше за сервер
    // і працює, коли сервер недоступний. Так само — екран для співаків.
    if (this.isController) return;
    if (
      message.type === 'full' &&
      message.deck &&
      message.deck.builtAt !== this.snapshot.deck?.builtAt
    ) {
      this.set({ deck: message.deck });
    }
    if (
      (message.type === 'full' || message.type === 'state') &&
      !sameContent(message.state, this.snapshot.state)
    ) {
      this.dirty = true;
      this.lastLocalAt = Date.now();
      this.set({ state: message.state });
    }
  }

  private refreshDisplayOnline(): void {
    const local = Date.now() - this.localDisplayAt < ALIVE_INTERVAL_MS * 2.5;
    const displayOnline = this.snapshot.presence.displays > 0 || local;
    const stageOnline =
      this.snapshot.presence.stages > 0 || Date.now() - this.localStageAt < ALIVE_INTERVAL_MS * 2.5;
    if (displayOnline !== this.snapshot.displayOnline || stageOnline !== this.snapshot.stageOnline)
      this.set({ displayOnline, stageOnline });
  }

  // ── кеш ───────────────────────────────────────────────────────────────────

  private persist(): void {
    if (this.role === 'remote') return;
    try {
      const { state, deck } = this.snapshot;
      localStorage.setItem(cacheKey(this.roomCode), JSON.stringify({ state, deck }));
    } catch {
      // сховище переповнене або недоступне
    }
  }

  private restore(): void {
    if (this.role === 'remote' || this.restartPending) return;
    try {
      const raw = JSON.parse(localStorage.getItem(cacheKey(this.roomCode)) ?? 'null') as {
        state?: unknown;
        deck?: unknown;
      } | null;
      const state = LiveStateZ.safeParse(raw?.state);
      const deck = LiveDeckZ.safeParse(raw?.deck);
      if (!state.success || !deck.success) return;
      // Пульт відкриває конкретний сетліст: чужий кеш йому не потрібен.
      if (this.options.setlistId && deck.data.setlistId !== this.options.setlistId) return;
      this.snapshot = { ...this.snapshot, state: state.data, deck: deck.data };
    } catch {
      // пошкоджений кеш ігноруємо
    }
  }
}

/** Усі медіа деки (фони, сторінки презентацій, логотип) — для передзавантаження. */
export function deckMediaUrls(deck: LiveDeck): string[] {
  const urls = new Set<string>();
  if (deck.logoUrl) urls.add(deck.logoUrl);
  if (deck.splashUrl) urls.add(deck.splashUrl);
  for (const theme of Object.values(deck.themes)) {
    if (theme.bgMedia?.url) urls.add(theme.bgMedia.url);
    if (theme.bgMedia?.thumbUrl) urls.add(theme.bgMedia.thumbUrl);
  }
  for (const item of deck.items) {
    if (item.audio?.url) urls.add(item.audio.url);
    for (const slide of item.slides) if (slide.kind === 'image') urls.add(slide.url);
  }
  return [...urls];
}

/** Просимо Service Worker закешувати медіа сетліста (розділ 9.4). */
function precacheDeck(deck: LiveDeck): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const urls = deckMediaUrls(deck);
  if (urls.length === 0) return;
  void navigator.serviceWorker.ready
    .then((registration) => registration.active?.postMessage({ type: 'PRECACHE', urls }))
    .catch(() => undefined);
}

const EMPTY: LiveSnapshot = {
  state: INITIAL_LIVE_STATE,
  deck: null,
  presence: { displays: 0, controls: 0, remotes: 0, stages: 0 },
  connected: false,
  joined: false,
  displayOnline: false,
  stageOnline: false,
  videoProgress: null,
  audioProgress: null,
  error: null,
};
const noop = () => () => undefined;
const emptySnapshot = () => EMPTY;

export function useLiveRoom(
  roomCode: string | null,
  role: RoomRole,
  options: Options & { onKey?: (key: KeyInfo) => void } = {},
) {
  const [client, setClient] = useState<LiveClient | null>(null);
  const { token, setlistId, restart, onKey } = options;
  // Обробник клавіш з екрана — через ref, щоб його зміна не перестворювала клієнт.
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;

  useEffect(() => {
    if (!roomCode) return;
    const instance = new LiveClient(roomCode.toUpperCase(), role, { token, setlistId, restart });
    instance.setKeyHandler((key) => onKeyRef.current?.(key));
    instance.start();
    setClient(instance);
    return () => {
      instance.stop();
      setClient(null);
    };
  }, [roomCode, role, token, setlistId, restart]);

  const snapshot = useSyncExternalStore(
    client?.subscribe ?? noop,
    client?.getSnapshot ?? emptySnapshot,
    emptySnapshot,
  );
  const dispatch = useCallback((action: LiveAction) => client?.dispatch(action), [client]);
  const reportProgress = useCallback(
    (progress: VideoProgress) => client?.reportProgress(progress),
    [client],
  );
  const reportAudio = useCallback(
    (progress: AudioProgress) => client?.reportAudio(progress),
    [client],
  );
  const forwardKey = useCallback((key: KeyInfo) => client?.forwardKey(key), [client]);
  const move = useCallback(
    (itemId: string, afterId: string | null) =>
      client?.move(itemId, afterId) ?? Promise.resolve('Пульт ще не готовий'),
    [client],
  );
  return { ...snapshot, dispatch, reportProgress, reportAudio, forwardKey, move };
}

/** Прогрес імпорту / експорту через сокет команди (import:progress, export:progress). */
export function useJobEvents(handlers: {
  onImport?: (progress: ImportProgress) => void;
  onExport?: (progress: ExportProgress) => void;
}): void {
  const { onImport, onExport } = handlers;
  useEffect(() => {
    const socket = createSocket();
    if (onImport) socket.on('import:progress', onImport);
    if (onExport) socket.on('export:progress', onExport);
    return () => {
      socket.disconnect();
    };
  }, [onImport, onExport]);
}
