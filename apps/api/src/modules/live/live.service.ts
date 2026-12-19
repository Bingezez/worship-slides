import { Injectable, Logger } from '@nestjs/common';
import {
  audioOnEnter,
  INITIAL_LIVE_STATE,
  LiveDeckZ,
  LiveStateZ,
  normalizeLiveState,
  reduceLive,
  type FullState,
  type LiveAction,
  type LiveDeck,
  type LiveState,
} from '@ws/shared';
import { PrismaService, RedisService, TeamEvents } from '../../common/core.module';
import { DeckService } from './deck.service';

export type Room = { code: string; teamId: string };

export interface Broadcaster {
  full(code: string, full: FullState): void;
  update(code: string, state: LiveState): void;
}

/**
 * Стан кімнат показу. Сервер — джерело правди: стан і дека лежать у Redis
 * (переживають перезапуск API), а в пам'яті тримається кеш для швидких переходів.
 */
@Injectable()
export class LiveService {
  private readonly log = new Logger(LiveService.name);
  private readonly cache = new Map<string, FullState>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private broadcaster: Broadcaster | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly decks: DeckService,
    events: TeamEvents,
  ) {
    events.onContentChanged((teamId) => {
      this.refreshTeam(teamId).catch((err) => this.log.error(`refresh ${teamId}: ${err}`));
    });
  }

  setBroadcaster(broadcaster: Broadcaster): void {
    this.broadcaster = broadcaster;
  }

  async roomByCode(code: string): Promise<Room | null> {
    const team = await this.prisma.team.findUnique({ where: { roomCode: code.toUpperCase() } });
    return team ? { code: team.roomCode, teamId: team.id } : null;
  }

  async read(code: string): Promise<FullState> {
    const cached = this.cache.get(code);
    if (cached) return cached;

    const [rawState, rawDeck] = await this.redis.client.mget(stateKey(code), deckKey(code));
    const state = LiveStateZ.safeParse(safeJson(rawState));
    const deck = LiveDeckZ.safeParse(safeJson(rawDeck));
    const full: FullState = {
      state: state.success ? state.data : INITIAL_LIVE_STATE,
      deck: deck.success ? deck.data : null,
    };
    this.cache.set(code, full);
    return full;
  }

  /** Пульт відкрив сетліст: збираємо деку; позицію зберігаємо, якщо сетліст той самий. */
  load(room: Room, setlistId: string, restart = false): Promise<FullState | null> {
    return this.withLock(room.code, async () => {
      const deck = await this.decks.forSetlist(room.teamId, setlistId, true);
      if (!deck) return null;
      const current = await this.read(room.code);

      let state: LiveState;
      if (current.state.setlistId === setlistId && !restart) {
        // Пульт перезавантажили посеред служіння — позиція зберігається.
        state = normalizeLiveState(current.state, deck, current.deck);
      } else {
        const first = deck.items.find((i) => i.slides.length > 0);
        state = {
          setlistId,
          itemId: first?.id ?? null,
          slideIndex: 0,
          // «Почати показ»: на екрані одразу перший слайд (стартовий, якщо він увімкнений).
          mode: 'SLIDE',
          themeId: null,
          // масштаб тексту підібрано під цей екран — зберігаємо між служіннями
          textScale: current.state.textScale,
          video: {
            ...current.state.video,
            playing: true,
            seekTo: 0,
            seq: current.state.video.seq + 1,
          },
          audio: audioOnEnter(
            { ...current.state.audio, itemId: null, playing: false, seekTo: null },
            deck,
            first?.id ?? null,
          ),
          version: current.state.version + 1,
        };
      }
      const full = { state, deck };
      await this.save(room.code, full, true);
      this.broadcaster?.full(room.code, full);
      return full;
    });
  }

  /** Застосовує дію пульта; повертає новий стан або null, якщо нічого не змінилося. */
  dispatch(code: string, action: LiveAction): Promise<LiveState | null> {
    return this.withLock(code, async () => {
      const current = await this.read(code);
      const state = reduceLive(current.state, current.deck, action);
      if (state === current.state) return null;
      await this.save(code, { state, deck: current.deck }, false);
      this.broadcaster?.update(code, state);
      return state;
    });
  }

  /** Вміст команди змінився (пісня, сетліст, тема…) — перебудувати деку відкритого сетліста. */
  async refreshTeam(teamId: string): Promise<void> {
    const team = await this.prisma.team.findUnique({ where: { id: teamId } });
    if (!team) return;
    const code = team.roomCode;

    await this.withLock(code, async () => {
      const current = await this.read(code);
      if (!current.state.setlistId) return;
      const deck = await this.decks.forSetlist(teamId, current.state.setlistId, true);
      const state: LiveState = deck
        ? normalizeLiveState(current.state, deck, current.deck)
        : {
            ...current.state,
            setlistId: null,
            itemId: null,
            slideIndex: 0,
            version: current.state.version + 1,
          };
      const full = { state, deck };
      await this.save(code, full, true);
      this.broadcaster?.full(code, full);
    });
  }

  private async save(code: string, full: FullState, withDeck: boolean): Promise<void> {
    this.cache.set(code, full);
    const pipeline = this.redis.client.multi().set(stateKey(code), JSON.stringify(full.state));
    if (withDeck) {
      if (full.deck) pipeline.set(deckKey(code), JSON.stringify(full.deck));
      else pipeline.del(deckKey(code));
    }
    await pipeline.exec();
  }

  /** Послідовне виконання операцій над однією кімнатою. */
  private withLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(code) ?? Promise.resolve();
    const next = previous.then(fn, fn);
    this.locks.set(
      code,
      next.catch(() => undefined),
    );
    return next;
  }
}

const stateKey = (code: string) => `live:${code}:state`;
const deckKey = (code: string) => `live:${code}:deck`;

function safeJson(raw: string | null | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export type { LiveDeck };
