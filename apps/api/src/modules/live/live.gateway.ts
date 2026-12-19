import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { loadEnv, verifyToken } from '@ws/config';
import {
  AudioPatchZ,
  AudioProgressZ,
  ControlGotoZ,
  ControlLoadZ,
  ControlModeZ,
  ControlTextScaleZ,
  ControlThemeZ,
  EVENTS_CHANNEL,
  RoomJoinZ,
  SetlistMoveZ,
  VideoPatchZ,
  VideoProgressZ,
  type Ack,
  type ClientToServerEvents,
  type LiveAction,
  type RoomPresence,
  type RoomRole,
  type ServerToClientEvents,
  type WorkerEvent,
} from '@ws/shared';
import { SESSION_COOKIE, type AuthContext } from '../../common/context';
import { SetlistsService } from '../setlists/setlists.module';
import { RedisService } from '../../common/core.module';
import { SessionsService } from '../auth/sessions.service';
import { LiveService } from './live.service';

type SocketData = {
  auth?: AuthContext | null;
  room?: { code: string; teamId: string; role: RoomRole };
  displayReady?: boolean;
};
type IoServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
type IoSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export type RemoteTokenPayload = { t: 'remote'; teamId: string; roomCode: string };

const env = loadEnv();
const roomChannel = (code: string) => `room:${code}`;
const teamChannel = (teamId: string) => `team:${teamId}`;

function corsOrigin(origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) {
  // У розробці дозволяємо будь-яке джерело (доступ з телефона за IP у локальній мережі).
  const allowed =
    env.NODE_ENV !== 'production' || !origin || origin === new URL(env.APP_URL).origin;
  cb(null, allowed);
}

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

/** Socket.IO: кімнати показу, команди пульта, прогрес імпорту/експорту (розділ 9). */
@WebSocketGateway({ cors: { origin: corsOrigin, credentials: true } })
export class LiveGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer() private server!: IoServer;
  private readonly log = new Logger(LiveGateway.name);

  constructor(
    private readonly live: LiveService,
    private readonly sessions: SessionsService,
    private readonly redis: RedisService,
    private readonly setlists: SetlistsService,
  ) {}

  afterInit(server: IoServer): void {
    // Авторизація за cookie сесії — до того, як сокет почне приймати події.
    server.use((socket, next) => {
      this.sessions
        .resolve(readCookie(socket.handshake.headers.cookie, SESSION_COOKIE))
        .then((auth) => {
          socket.data.auth = auth;
          if (auth) void socket.join(teamChannel(auth.teamId));
          next();
        })
        .catch(() => next());
    });

    this.live.setBroadcaster({
      full: (code, full) => server.to(roomChannel(code)).emit('state:full', full),
      update: (code, state) => server.to(roomChannel(code)).emit('state:update', state),
    });

    // Події від worker-а (прогрес імпорту та експорту) → сокети команди.
    const sub = this.redis.subscriber();
    void sub.subscribe(EVENTS_CHANNEL);
    sub.on('message', (_channel, message) => {
      try {
        const event = JSON.parse(message) as WorkerEvent;
        if (event.event === 'import:progress') {
          server.to(teamChannel(event.teamId)).emit('import:progress', event.payload);
        } else if (event.event === 'export:progress') {
          server.to(teamChannel(event.teamId)).emit('export:progress', event.payload);
        }
      } catch (err) {
        this.log.warn(`Некоректна подія worker-а: ${err}`);
      }
    });
  }

  handleDisconnect(socket: IoSocket): void {
    const room = socket.data.room;
    if (room) void this.emitPresence(room.code);
  }

  @SubscribeMessage('room:join')
  async join(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<Ack> {
    const parsed = RoomJoinZ.safeParse(body);
    if (!parsed.success) return { ok: false, error: 'Некоректний код кімнати' };
    const { roomId, role, token } = parsed.data;

    const room = await this.live.roomByCode(roomId);
    if (!room) {
      // Захист від підбору коду: не більше 20 невдалих спроб за хвилину з однієї адреси.
      const ip = String(socket.handshake.headers['x-real-ip'] ?? socket.handshake.address);
      const key = `rl:join:${ip}`;
      const misses = await this.redis.client.incr(key);
      if (misses === 1) await this.redis.client.expire(key, 60);
      if (misses > 20) {
        socket.disconnect(true);
        return { ok: false, error: 'Забагато спроб. Спробуйте за хвилину.' };
      }
      return { ok: false, error: 'Кімнату не знайдено. Перевірте код.' };
    }

    const sameTeam = socket.data.auth?.teamId === room.teamId;
    if (role === 'control' && !sameTeam) return { ok: false, error: 'Потрібно увійти' };
    if (role === 'remote' && !sameTeam) {
      const payload = verifyToken<RemoteTokenPayload>(env.AUTH_SECRET, token);
      const valid =
        payload?.t === 'remote' && payload.teamId === room.teamId && payload.roomCode === room.code;
      if (!valid)
        return { ok: false, error: 'QR-код недійсний або прострочений. Відскануйте його знову.' };
    }

    const previous = socket.data.room;
    if (previous && previous.code !== room.code) {
      await socket.leave(roomChannel(previous.code));
      void this.emitPresence(previous.code);
    }
    socket.data.room = { ...room, role };
    socket.data.displayReady = false;
    await socket.join(roomChannel(room.code));

    socket.emit('state:full', await this.live.read(room.code));
    void this.emitPresence(room.code);
    return { ok: true };
  }

  @SubscribeMessage('display:ready')
  displayReady(@ConnectedSocket() socket: IoSocket): void {
    const room = socket.data.room;
    if (room?.role !== 'display') return;
    socket.data.displayReady = true;
    void this.emitPresence(room.code);
  }

  @SubscribeMessage('control:load')
  async load(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<Ack> {
    const room = socket.data.room;
    const parsed = ControlLoadZ.safeParse(body);
    if (room?.role !== 'control' || !parsed.success) return { ok: false, error: 'Недоступно' };
    const full = await this.live.load(room, parsed.data.setlistId, parsed.data.restart ?? false);
    return full ? { ok: true } : { ok: false, error: 'Сетліст не знайдено' };
  }

  @SubscribeMessage('control:goto')
  goto(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<void> {
    const parsed = ControlGotoZ.safeParse(body);
    return parsed.success
      ? this.dispatch(socket, { type: 'goto', ...parsed.data })
      : Promise.resolve();
  }

  @SubscribeMessage('control:next')
  next(@ConnectedSocket() socket: IoSocket): Promise<void> {
    return this.dispatch(socket, { type: 'next' });
  }

  @SubscribeMessage('control:prev')
  prev(@ConnectedSocket() socket: IoSocket): Promise<void> {
    return this.dispatch(socket, { type: 'prev' });
  }

  @SubscribeMessage('control:mode')
  mode(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<void> {
    const parsed = ControlModeZ.safeParse(body);
    return parsed.success
      ? this.dispatch(socket, { type: 'mode', ...parsed.data })
      : Promise.resolve();
  }

  @SubscribeMessage('control:theme')
  theme(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<void> {
    const parsed = ControlThemeZ.safeParse(body);
    return parsed.success
      ? this.dispatch(socket, { type: 'theme', ...parsed.data })
      : Promise.resolve();
  }

  @SubscribeMessage('control:textScale')
  textScale(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<void> {
    const parsed = ControlTextScaleZ.safeParse(body);
    return parsed.success
      ? this.dispatch(socket, { type: 'textScale', value: parsed.data.value })
      : Promise.resolve();
  }

  @SubscribeMessage('control:video')
  video(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<void> {
    const parsed = VideoPatchZ.safeParse(body);
    return parsed.success
      ? this.dispatch(socket, { type: 'video', patch: parsed.data })
      : Promise.resolve();
  }

  @SubscribeMessage('control:audio')
  audio(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<void> {
    const parsed = AudioPatchZ.safeParse(body);
    return parsed.success
      ? this.dispatch(socket, { type: 'audio', patch: parsed.data })
      : Promise.resolve();
  }

  /** Пересунути пункт програми з пульта чи телефона; дека оновиться сама. */
  @SubscribeMessage('control:move')
  async move(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): Promise<Ack> {
    const room = socket.data.room;
    const parsed = SetlistMoveZ.safeParse(body);
    if (!room || (room.role !== 'control' && room.role !== 'remote') || !parsed.success)
      return { ok: false, error: 'Недоступно' };
    const { state } = await this.live.read(room.code);
    if (!state.setlistId) return { ok: false, error: 'Програму ще не відкрито на пульті' };
    try {
      await this.setlists.move(room.teamId, state.setlistId, parsed.data);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Не вдалося пересунути' };
    }
  }

  @SubscribeMessage('display:audio')
  audioProgress(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): void {
    const room = socket.data.room;
    const parsed = AudioProgressZ.safeParse(body);
    if (room?.role !== 'display' || !parsed.success) return;
    socket.to(roomChannel(room.code)).emit('audio:progress', parsed.data);
  }

  /** Хід відтворення відео: екран → пульти тієї самої кімнати (стан не зберігається). */
  @SubscribeMessage('display:progress')
  progress(@ConnectedSocket() socket: IoSocket, @MessageBody() body: unknown): void {
    const room = socket.data.room;
    const parsed = VideoProgressZ.safeParse(body);
    if (room?.role !== 'display' || !parsed.success) return;
    socket.to(roomChannel(room.code)).emit('video:progress', parsed.data);
  }

  /** Екран лише приймає стан: команди дозволені тільки пульту і remote (розділ 13.2). */
  private async dispatch(socket: IoSocket, action: LiveAction): Promise<void> {
    const room = socket.data.room;
    if (!room || room.role === 'display' || room.role === 'stage') return;
    await this.live.dispatch(room.code, action);
  }

  private async emitPresence(code: string): Promise<void> {
    const sockets = await this.server.in(roomChannel(code)).fetchSockets();
    const presence: RoomPresence = { displays: 0, controls: 0, remotes: 0, stages: 0 };
    for (const s of sockets) {
      const role = s.data.room?.role;
      if (role === 'display' && s.data.displayReady) presence.displays++;
      else if (role === 'control') presence.controls++;
      else if (role === 'remote') presence.remotes++;
      else if (role === 'stage') presence.stages++;
    }
    this.server.to(roomChannel(code)).emit('room:presence', presence);
  }
}
