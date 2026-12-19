import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { createSetlist, createSong, registerViaApi } from './helpers';

/** Однотонний PNG заданого кольору, зібраний у браузері. */
async function solidPng(page: Page, color: string): Promise<Buffer> {
  const base64 = await page.evaluate(async (fill: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 160, 90);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, color);
  return Buffer.from(base64, 'base64');
}

/** Завантажує картинку в бібліотеку «Фони» через API і повертає її id. */
async function uploadImage(request: APIRequestContext, name: string, png: Buffer): Promise<string> {
  const { uploadUrl, key } = (await (
    await request.post('/api/v1/media/upload-url', {
      data: { kind: 'image', fileName: name, mime: 'image/png', size: png.length },
    })
  ).json()) as { uploadUrl: string; key: string };
  expect(
    (
      await request.put(uploadUrl, {
        headers: { 'content-type': 'application/octet-stream' },
        data: png,
      })
    ).status(),
  ).toBe(200);
  const created = await request.post('/api/v1/media', {
    data: { key, name, width: 160, height: 90 },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

type TeamDto = { startSlideMedia: Array<{ id: string; name: string }> };

test('статичні стартові слайди: QR-код показується після титульного, порядок і видалення', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'static', { startSlide: true });
  const song = await createSong(page.request);
  const setlist = await createSetlist(
    page.request,
    [{ type: 'SONG', songId: song.id }],
    'Недільне служіння',
  );
  await page.goto('/');
  const qrId = await uploadImage(page.request, 'qr.png', await solidPng(page, '#ffffff'));
  const posterId = await uploadImage(page.request, 'poster.png', await solidPng(page, '#ff6600'));
  const team = async () =>
    (await (await page.request.get('/api/v1/team')).json()) as TeamDto;

  // лише картинки команди; чужі/неіснуючі id відхиляються
  expect(
    (await page.request.patch('/api/v1/team', { data: { startSlideMediaIds: ['nope'] } })).status(),
  ).toBe(400);
  const patched = await page.request.patch('/api/v1/team', {
    data: { startSlideMediaIds: [qrId, posterId] },
  });
  expect(patched.status(), await patched.text()).toBe(200);
  expect((await team()).startSlideMedia.map((m) => m.name)).toEqual(['qr.png', 'poster.png']);

  // картка стартового слайда показує кількість статичних слайдів
  await page.goto(`/setlists/${setlist.id}`);
  await expect(page.getByText('Недільне служіння + 2 стат.')).toBeVisible();

  // показ: титульний → QR → афіша → пісня
  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Почати показ' }).click();
  const display = await popup;
  await expect(display.getByText('Недільне служіння')).toBeVisible();
  const grid = page.getByRole('main', { name: 'Слайди' });
  await expect(grid.getByRole('button', { name: /Показати слайд/ })).toHaveCount(3);

  await page.keyboard.press('ArrowRight');
  const shown = display.locator('img[src*="/media/"]').last();
  await expect(shown).toBeVisible();
  expect(await shown.getAttribute('src')).toContain('/media/');
  await expect(display.getByText('Недільне служіння')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(grid.getByRole('button', { name: /Показати слайд 3/ })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Рядок один')).toBeVisible();
  await display.close();

  // переставити місцями і прибрати — з картки стартового слайда
  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: /Стартовий слайд/ }).click();
  await page.getByRole('button', { name: 'Пересунути «qr.png» правіше' }).click();
  await expect
    .poll(async () => (await team()).startSlideMedia.map((m) => m.name))
    .toEqual(['poster.png', 'qr.png']);
  await page.getByRole('button', { name: 'Прибрати слайд «poster.png»' }).click();
  await expect.poll(async () => (await team()).startSlideMedia.map((m) => m.name)).toEqual([
    'qr.png',
  ]);
  await expect(page.getByText('Недільне служіння + 1 стат.')).toBeVisible();

  // додати через вибір із бібліотеки
  await page.getByRole('button', { name: 'Додати слайд' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /poster\.png/ })
    .click();
  await expect
    .poll(async () => (await team()).startSlideMedia.map((m) => m.name))
    .toEqual(['qr.png', 'poster.png']);

  // видалення картинки з бібліотеки прибирає її і зі стартових слайдів
  expect((await page.request.delete(`/api/v1/media/${posterId}`)).status()).toBe(204);
  expect((await team()).startSlideMedia.map((m) => m.name)).toEqual(['qr.png']);

  // стартовий слайд вимкнено — статичні теж не показуються
  await page.request.patch('/api/v1/team', { data: { startSlide: false } });
  await page.goto(`/control/${setlist.id}?start=1`);
  await expect(
    page.getByRole('main', { name: 'Слайди' }).getByRole('button', { name: /Показати слайд/ }),
  ).toHaveCount(4); // слайди пісні
  expect(account.roomCode).toBeTruthy();
});
