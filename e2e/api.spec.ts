import { expect, request as playwrightRequest, test } from '@playwright/test';
import { io } from 'socket.io-client';
import {
  API,
  createSetlist,
  createSong,
  registerViaApi,
  SONG_TEXT,
  uniqueEmail,
  waitJob,
} from './helpers';

test.describe('API: авторизація та ролі', () => {
  test('без входу API недоступний', async ({ playwright }) => {
    const anon = await playwright.request.newContext({ baseURL: API });
    expect((await anon.get('/api/v1/songs')).status()).toBe(401);
    expect((await anon.get('/api/v1/health')).status()).toBe(200);
    await anon.dispose();
  });

  test('команди ізольовані одна від одної', async ({ playwright }) => {
    const a = await playwright.request.newContext({ baseURL: API });
    const b = await playwright.request.newContext({ baseURL: API });
    await registerViaApi(a, 'team-a');
    await registerViaApi(b, 'team-b');
    const song = await createSong(a, 'Секретна пісня');

    expect((await b.get(`/api/v1/songs/${song.id}`)).status()).toBe(404);
    expect(
      (await b.patch(`/api/v1/songs/${song.id}`, { data: { title: 'Зламано' } })).status(),
    ).toBe(404);
    expect((await b.delete(`/api/v1/songs/${song.id}`)).status()).toBe(404);
    const list = (await (await b.get('/api/v1/songs')).json()) as { total: number };
    expect(list.total).toBe(0);
    // чужу пісню не можна додати у свій сетліст
    const setlist = await b.post('/api/v1/setlists', {
      data: { name: 'B', date: new Date().toISOString() },
    });
    const { id } = (await setlist.json()) as { id: string };
    const put = await b.put(`/api/v1/setlists/${id}/items`, {
      data: { items: [{ type: 'SONG', songId: song.id }] },
    });
    expect(put.status()).toBe(400);
    await a.dispose();
    await b.dispose();
  });

  test('оператор веде показ, але не редагує вміст', async ({ playwright }) => {
    const admin = await playwright.request.newContext({ baseURL: API });
    await registerViaApi(admin, 'roles');
    const song = await createSong(admin);

    const email = uniqueEmail('operator');
    const added = await admin.post('/api/v1/team/members', {
      data: { email, name: 'Оператор', role: 'OPERATOR', password: 'operator-pass-1' },
    });
    expect(added.status()).toBe(201);

    const operator = await playwright.request.newContext({ baseURL: API });
    expect(
      (
        await operator.post('/api/v1/auth/login', { data: { email, password: 'operator-pass-1' } })
      ).status(),
    ).toBe(200);

    expect((await operator.get(`/api/v1/songs/${song.id}`)).status()).toBe(200);
    expect(
      (await operator.post('/api/v1/songs', { data: { title: 'X', sections: [] } })).status(),
    ).toBe(403);
    expect((await operator.delete(`/api/v1/songs/${song.id}`)).status()).toBe(403);
    expect(
      (await operator.post('/api/v1/import/text', { data: { text: SONG_TEXT } })).status(),
    ).toBe(403);
    expect((await operator.get('/api/v1/team/members')).status()).toBe(403);
    expect((await operator.post('/api/v1/live/remote-token')).status()).toBe(200);

    // останнього адміністратора не можна понизити
    const members = (await (await admin.get('/api/v1/team/members')).json()) as Array<{
      userId: string;
      role: string;
    }>;
    const self = members.find((m) => m.role === 'ADMIN')!;
    expect(
      (
        await admin.patch(`/api/v1/team/members/${self.userId}`, { data: { role: 'EDITOR' } })
      ).status(),
    ).toBe(403);
    await admin.dispose();
    await operator.dispose();
  });

  test('невірний пароль і повторна реєстрація відхиляються', async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ baseURL: API });
    const account = await registerViaApi(ctx, 'dup');
    const again = await ctx.post('/api/v1/auth/register', {
      data: { email: account.email, password: 'another-pass-1', name: 'X', teamName: 'Y' },
    });
    expect(again.status()).toBe(409);
    const anon = await playwright.request.newContext({ baseURL: API });
    expect(
      (
        await anon.post('/api/v1/auth/login', {
          data: { email: account.email, password: 'wrong-pass' },
        })
      ).status(),
    ).toBe(401);
    await ctx.dispose();
    await anon.dispose();
  });
});

test.describe('API: імпорт і файли', () => {
  test('імпорт тексту: акорди прибрано, секції та порядок визначено', async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ baseURL: API });
    await registerViaApi(ctx, 'import');
    const { jobId } = (await (
      await ctx.post('/api/v1/import/text', { data: { text: SONG_TEXT } })
    ).json()) as { jobId: string };
    const job = await waitJob<{
      status: string;
      error: string | null;
      result: {
        title: string;
        order: string[];
        sections: Array<{ code: string; lines: string[]; slides: string[][] }>;
      };
    }>(ctx, `/api/v1/import/jobs/${jobId}`);

    expect(job.status, job.error ?? '').toBe('done');
    expect(job.result.title).toBe('Пісня для тесту');
    expect(job.result.order).toEqual(['V1', 'C', 'V2', 'C']);
    expect(job.result.sections.map((s) => s.code)).toEqual(['V1', 'C', 'V2']);
    expect(JSON.stringify(job.result)).not.toContain('Am   F');
    expect(job.result.sections[0]!.slides.flat()).toEqual(job.result.sections[0]!.lines);
    await ctx.dispose();
  });

  test('SSRF: посилання у приватну мережу відхиляється', async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ baseURL: API });
    await registerViaApi(ctx, 'ssrf');
    for (const url of [
      'http://127.0.0.1:3001/api/v1/health',
      'http://169.254.169.254/latest/meta-data/',
      'http://localhost/',
    ]) {
      const { jobId } = (await (
        await ctx.post('/api/v1/import/url', { data: { url } })
      ).json()) as { jobId: string };
      const job = await waitJob<{ status: string; error: string | null }>(
        ctx,
        `/api/v1/import/jobs/${jobId}`,
      );
      expect(job.status, url).toBe('failed');
      expect(job.error).toMatch(/приватну мережу/);
    }
    expect(
      (await ctx.post('/api/v1/import/url', { data: { url: 'ftp://example.com/a' } })).status(),
    ).toBe(400);
    await ctx.dispose();
  });

  test('завантаження: перевірка типу, розміру, вмісту та підпису', async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ baseURL: API });
    await registerViaApi(ctx, 'upload');
    const ask = (data: object) => ctx.post('/api/v1/media/upload-url', { data });

    expect(
      (
        await ask({ kind: 'image', fileName: 'a.exe', mime: 'application/x-msdownload', size: 10 })
      ).status(),
    ).toBe(415);
    expect(
      (
        await ask({ kind: 'image', fileName: 'a.jpg', mime: 'image/jpeg', size: 21 * 1024 * 1024 })
      ).status(),
    ).toBe(413);

    const ok = (await (
      await ask({ kind: 'image', fileName: 'a.png', mime: 'image/png', size: 100 })
    ).json()) as { uploadUrl: string; key: string };
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const headers = { 'content-type': 'application/octet-stream' };

    // вміст не відповідає заявленому типу
    expect(
      (
        await ctx.put(ok.uploadUrl, { headers, data: Buffer.from('<script>alert(1)</script>') })
      ).status(),
    ).toBe(415);
    // підроблений підпис
    expect(
      (await ctx.put(ok.uploadUrl.slice(0, -4) + 'aaaa', { headers, data: png })).status(),
    ).toBe(403);
    // коректне завантаження
    expect((await ctx.put(ok.uploadUrl, { headers, data: png })).status()).toBe(200);
    const media = await ctx.post('/api/v1/media', {
      data: { key: ok.key, name: 'a.png', width: 1, height: 1 },
    });
    expect(media.status()).toBe(201);
    const { url } = (await media.json()) as { url: string };
    const file = await ctx.get(url);
    expect(file.status()).toBe(200);
    expect(file.headers()['content-type']).toBe('image/png');
    expect((await file.body()).equals(png)).toBe(true);

    // вихід за межі сховища та чужий ключ
    expect((await ctx.get('/api/v1/files/media/..%2F..%2F.env')).status()).toBe(404);
    expect(
      (
        await ctx.post('/api/v1/media', { data: { key: 'media/other-team/x.png', name: 'x' } })
      ).status(),
    ).toBe(400);
    await ctx.dispose();
  });
});

test.describe('Сокети: кімната показу', () => {
  test('екран отримує стан, але не може керувати; remote потребує токена', async ({
    playwright,
  }) => {
    const ctx = await playwright.request.newContext({ baseURL: API });
    const account = await registerViaApi(ctx, 'socket');
    const song = await createSong(ctx);
    const setlist = await createSetlist(ctx, [{ type: 'SONG', songId: song.id }]);
    const cookie = (await ctx.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    type Ack = { ok: boolean; error?: string };
    type State = { itemId: string | null; slideIndex: number; mode: string; version: number };
    const connect = (extraHeaders?: Record<string, string>) =>
      io(API, { transports: ['websocket'], extraHeaders, forceNew: true });
    const emit = (socket: ReturnType<typeof io>, event: string, payload?: unknown) =>
      new Promise<Ack>((resolve) =>
        payload === undefined ? socket.emit(event, resolve) : socket.emit(event, payload, resolve),
      );
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // пульт (із сесією) відкриває сетліст
    const control = connect({ cookie });
    let controlState: State | null = null;
    control.on('state:full', (full: { state: State }) => (controlState = full.state));
    control.on('state:update', (state: State) => (controlState = state));
    expect(await emit(control, 'room:join', { roomId: account.roomCode, role: 'control' })).toEqual(
      { ok: true },
    );
    expect(await emit(control, 'control:load', { setlistId: setlist.id })).toEqual({ ok: true });

    // екран: без входу, лише за кодом кімнати
    const display = connect();
    let displayState: State | null = null;
    let deckItems = 0;
    display.on('state:full', (full: { state: State; deck: { items: unknown[] } | null }) => {
      displayState = full.state;
      deckItems = full.deck?.items.length ?? 0;
    });
    display.on('state:update', (state: State) => (displayState = state));
    expect(await emit(display, 'room:join', { roomId: account.roomCode, role: 'display' })).toEqual(
      { ok: true },
    );
    await sleep(200);
    expect(deckItems).toBe(1);
    expect(displayState!.slideIndex).toBe(0);

    // екран намагається керувати — стан не змінюється
    display.emit('control:next');
    display.emit('control:mode', { mode: 'BLACK' });
    await sleep(300);
    expect(displayState!.slideIndex).toBe(0);
    expect(displayState!.mode).toBe('SLIDE');

    // пульт перемикає слайд — екран отримує оновлення швидко (< 100 мс у локальній мережі)
    const started = Date.now();
    const updated = new Promise<State>((resolve) => display.once('state:update', resolve));
    control.emit('control:next');
    const next = await updated;
    expect(next.slideIndex).toBe(1);
    expect(Date.now() - started).toBeLessThan(100);

    // анонім не може стати пультом; remote без токена відхиляється, з токеном — керує
    const stranger = connect();
    expect(
      (await emit(stranger, 'room:join', { roomId: account.roomCode, role: 'control' })).ok,
    ).toBe(false);
    expect(
      (await emit(stranger, 'room:join', { roomId: account.roomCode, role: 'remote' })).ok,
    ).toBe(false);
    expect((await emit(stranger, 'room:join', { roomId: 'NOSUCH', role: 'display' })).ok).toBe(
      false,
    );
    const { token } = (await (await ctx.post('/api/v1/live/remote-token')).json()) as {
      token: string;
    };
    expect(
      await emit(stranger, 'room:join', { roomId: account.roomCode, role: 'remote', token }),
    ).toEqual({ ok: true });
    const viaRemote = new Promise<State>((resolve) => display.once('state:update', resolve));
    stranger.emit('control:mode', { mode: 'BLACK' });
    expect((await viaRemote).mode).toBe('BLACK');
    expect(controlState!.mode).toBe('BLACK');

    for (const socket of [control, display, stranger]) socket.disconnect();
    await ctx.dispose();
  });
});

test('PPTX-експорт сетліста завантажується за підписаним посиланням', async ({ playwright }) => {
  const ctx = await playwright.request.newContext({ baseURL: API });
  await registerViaApi(ctx, 'pptx');
  const song = await createSong(ctx);
  const setlist = await createSetlist(ctx, [
    { type: 'SONG', songId: song.id },
    { type: 'TEXT', title: 'Оголошення', text: 'Раз\n\nДва' },
  ]);
  const { jobId } = (await (
    await ctx.post(`/api/v1/export/setlist/${setlist.id}`, { data: { format: 'pptx' } })
  ).json()) as { jobId: string };
  const job = await waitJob<{
    status: string;
    error: string | null;
    downloadUrl: string | null;
    fileName: string;
  }>(ctx, `/api/v1/export/jobs/${jobId}`);
  expect(job.status, job.error ?? '').toBe('done');
  expect(job.fileName).toBe('Тестове служіння.pptx');

  const anon = await playwrightRequest.newContext({ baseURL: API });
  const file = await anon.get(job.downloadUrl!);
  expect(file.status()).toBe(200);
  expect((await file.body()).subarray(0, 2).toString()).toBe('PK');
  expect((await anon.get(job.downloadUrl!.split('?')[0]!)).status()).toBe(404);
  await anon.dispose();
  await ctx.dispose();
});
