import { expect, test, type Page } from '@playwright/test';
import { createSetlist, createSong, registerViaApi, waitJob } from './helpers';

/** Короткий WebM, записаний з canvas у браузері (без зовнішніх файлів). */
async function recordWebm(page: Page, seconds: number): Promise<Buffer> {
  const base64 = await page.evaluate(async (frames) => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d')!;
    const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
    recorder.start();
    for (let i = 0; i < frames; i++) {
      ctx.fillStyle = `hsl(${i * 6}, 80%, 50%)`;
      ctx.fillRect(0, 0, 320, 180);
      await new Promise((r) => setTimeout(r, 66));
    }
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary);
  }, seconds * 15);
  return Buffer.from(base64, 'base64');
}

test('керування відео з пульта: пауза, гучність, швидкість, перемотування, повтор, клавіші', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const account = await registerViaApi(page.request, 'video-ctl');
  await page.goto('/media');
  const clip = await recordWebm(page, 6);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: clip });
  await expect(page.getByText('clip.webm')).toBeVisible({ timeout: 30_000 });
  const media = (await (await page.request.get('/api/v1/media')).json()) as Array<{ id: string }>;
  const setlist = await createSetlist(page.request, [
    { type: 'VIDEO', mediaId: media[0]!.id, title: 'Ролик' },
  ]);

  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await display.mouse.click(200, 200); // перший клік дозволяє звук
  await page.getByRole('button', { name: /Показати слайд 1/ }).click();

  const video = display.locator('video');
  const prop = <T>(fn: (v: HTMLVideoElement) => T) => video.evaluate(fn);
  const controls = page.getByRole('region', { name: 'Керування відео' });
  await expect(controls).toBeVisible();
  await expect.poll(() => prop((v) => v.currentTime)).toBeGreaterThan(0.2);
  // пульт бачить хід відтворення з екрана
  await expect(controls.getByText(/^0:0[5-7]$/)).toBeVisible();

  // пауза / пуск
  await controls.getByRole('button', { name: 'Пауза' }).click();
  await expect.poll(() => prop((v) => v.paused)).toBe(true);
  await controls.getByRole('button', { name: 'Пуск' }).click();
  await expect.poll(() => prop((v) => v.paused)).toBe(false);

  // гучність і швидкість
  await controls.getByLabel('Гучність').fill('0.3');
  await expect.poll(() => prop((v) => Math.round(v.volume * 100))).toBe(30);
  await expect.poll(() => prop((v) => v.muted)).toBe(false);
  await controls.getByLabel('Швидкість відтворення').selectOption('1.5');
  await expect.poll(() => prop((v) => v.playbackRate)).toBe(1.5);

  // повтор
  await controls.getByRole('button', { name: 'Повтор' }).click();
  await expect.poll(() => prop((v) => v.loop)).toBe(true);

  // перемотування: пауза → з початку → клавіша ] (вперед на 10 с, у межах ролика)
  await page.keyboard.press('KeyK');
  await expect.poll(() => prop((v) => v.paused)).toBe(true);
  await page.keyboard.press('BracketRight');
  await expect.poll(() => prop((v) => v.currentTime)).toBeGreaterThan(4);
  await page.keyboard.press('BracketLeft');
  await expect.poll(() => prop((v) => v.currentTime)).toBeLessThan(1);

  // без звуку клавішею M
  await page.keyboard.press('KeyM');
  await expect.poll(() => prop((v) => v.muted)).toBe(true);

  // «З початку» запускає відтворення знову
  await controls.getByRole('button', { name: 'З початку' }).click();
  await expect.poll(() => prop((v) => v.paused)).toBe(false);

  // налаштування зберігаються для екрана, що підключився пізніше
  const second = await context.newPage();
  await second.goto(`/display/${account.roomCode}`);
  await expect
    .poll(() => second.locator('video').evaluate((v: HTMLVideoElement) => v.playbackRate))
    .toBe(1.5);
});

test('фони в застосунку: темний цикл із відео, вибір у пункті, для всіх пісень', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await registerViaApi(page.request, 'bg');
  await page.goto('/media');
  const clip = await recordWebm(page, 6);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: clip });
  await expect(page.getByText('clip.webm', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Темний цикл із «clip.webm»' }).click();
  await expect(page.getByText('clip.webm (темний цикл)', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  const media = (await (await page.request.get('/api/v1/media')).json()) as Array<{
    id: string;
    name: string;
    width: number;
  }>;
  const loop = media.find((m) => m.name.includes('темний цикл'))!;
  expect(loop.width).toBe(1920);

  const a = await createSong(page.request, 'Пісня А');
  const b = await createSong(page.request, 'Пісня Б');
  const setlist = await createSetlist(page.request, [
    { type: 'SONG', songId: a.id },
    { type: 'SONG', songId: b.id },
  ]);
  const backgrounds = async () =>
    (
      (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items as Array<{
        style: { bgMediaId?: string } | null;
      }>
    ).map((i) => i.style?.bgMediaId);
  await page.goto(`/setlists/${setlist.id}`);
  const list = page.getByLabel('Елементи сетліста');
  await list.getByRole('button', { name: /^Пісня А/ }).click();
  await list.getByRole('button', { name: 'Фон', exact: true }).click();
  await page.getByLabel('Пошук у медіатеці').fill('темний');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /темний цикл/ })
    .click();
  await expect.poll(backgrounds).toEqual([loop.id, undefined]);
  await list.getByRole('button', { name: 'Цей фон для всіх пісень' }).click();
  await expect.poll(backgrounds).toEqual([loop.id, loop.id]);

  // посилання на приватну мережу відхиляється
  const res = await page.request.post('/api/v1/import/video', {
    data: { url: 'http://127.0.0.1:3001/x.mp4' },
  });
  const { jobId } = (await res.json()) as { jobId: string };
  const job = await waitJob<{ status: string; error: string | null }>(
    page.request,
    `/api/v1/import/jobs/${jobId}`,
  );
  expect(job.error).toContain('приватну мережу');
});

test('фон без слів із музикою', async ({ page, context }) => {
  const account = await registerViaApi(page.request, 'blank');
  const setlist = await createSetlist(page.request, [{ type: 'TEXT', title: 'А', text: 'Слово' }]);
  await page.goto(`/setlists/${setlist.id}`);
  const clip = await recordWebm(page, 3);
  const side = page.getByRole('complementary');
  await side.getByRole('button', { name: 'Фон без слів (+ музика)' }).click();
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'bg.webm', mimeType: 'video/webm', buffer: clip });
  type Item = { type: string; style: { bgMediaId?: string; bgOverlay?: number } | null };
  const read = async () =>
    (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items as Item[];
  await expect.poll(async () => (await read())[1]?.type, { timeout: 30_000 }).toBe('BLANK');
  expect((await read())[1]!.style).toMatchObject({ bgOverlay: 0 });
  // новий пункт одразу відкритий, музику можна вибрати тут же
  await expect(page.getByRole('button', { name: 'Вибрати музику' })).toBeVisible();

  await page.goto(`/control/${setlist.id}?start=1`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await expect(display.getByText('Слово').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('live-name')).toHaveText('2. bg.webm');
  await expect(display.locator('video').first()).toBeVisible();
  await expect(display.getByText('Слово')).toHaveCount(0);
  await expect(display.getByText('bg.webm')).toHaveCount(0);
});
