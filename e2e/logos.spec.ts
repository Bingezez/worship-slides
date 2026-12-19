import { expect, test } from '@playwright/test';
import { createSetlist, registerViaApi } from './helpers';

test('логотипи: зберегти кілька, вибрати інший для програми, побачити на екрані', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'logos', { startSlide: true });
  const setlist = await createSetlist(page.request, [{ type: 'TEXT', title: 'А', text: 'а' }]);
  await page.goto('/media');
  const png = async (color: string) =>
    Buffer.from(
      await page.evaluate((fill) => {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, 64, 64);
        return c.toDataURL('image/png').split(',')[1]!;
      }, color),
      'base64',
    );
  const red = await png('red');
  const blue = await png('blue');

  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: /Стартовий слайд/ }).click();
  const dialog = page.getByRole('dialog');
  const add = async (name: string, buffer: Buffer) => {
    await dialog.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer });
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  };
  // звичайний логотип — для всіх програм
  await page.getByRole('button', { name: 'Додати логотип' }).click();
  await add('red.png', red);
  // інший — лише для цієї програми
  await page.getByRole('radio', { name: 'Власний для цієї програми' }).click();
  await page.getByRole('button', { name: 'Вибрати логотип' }).click();
  await add('blue.png', blue);
  // обидва лишились у наборі, можна перемкнутись
  await page.getByRole('button', { name: 'Вибрати логотип' }).click();
  await expect(dialog.getByRole('button', { name: /^Вибрати логотип/ })).toHaveCount(2);
  await page.screenshot({ path: '.data/test-results/logos.png' });
  await dialog.getByRole('button', { name: 'Вибрати логотип «blue.png»' }).click();

  const media = (await (await page.request.get('/api/v1/media')).json()) as Array<{
    id: string;
    name: string;
    url: string;
    isLogo: boolean;
  }>;
  const saved = media.find((m) => m.name === 'blue.png')!;
  expect(media.every((m) => m.isLogo)).toBe(true);
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).intro?.blocks[0]
          .logoMediaId,
    )
    .toBe(saved.id);

  await page.goto(`/control/${setlist.id}?start=1`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await expect(display.locator(`img[src*="${saved.url}"]`).first()).toBeVisible();
  // режим «Лого» показує той самий логотип
  await page.keyboard.press('KeyL');
  await page.waitForTimeout(800);
  await expect(display.locator(`img[src*="${saved.url}"]`).first()).toBeVisible();
});

test('заставка: пункт-картинка і показ будь-коли клавішею I', async ({ page, context }) => {
  const account = await registerViaApi(page.request, 'splash');
  const setlist = await createSetlist(page.request, [{ type: 'TEXT', title: 'А', text: 'Слово' }]);
  await page.goto(`/setlists/${setlist.id}`);
  const buffer = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 90;
      c.getContext('2d')!.fillRect(0, 0, 160, 90);
      return c.toDataURL('image/png').split(',')[1]!;
    }),
    'base64',
  );
  await page.getByRole('button', { name: 'Картинка (JPG, PNG)' }).click();
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'splash.png', mimeType: 'image/png', buffer });
  type Item = { type: string; media: { id: string; url: string } | null };
  const read = async () =>
    (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items as Item[];
  await expect.poll(async () => (await read())[1]?.type, { timeout: 20_000 }).toBe('IMAGE');
  const media = (await read())[1]!.media!;
  const patched = await page.request.patch(`/api/v1/setlists/${setlist.id}`, {
    data: { intro: { blocks: [{ type: 'image', id: 'b1', mediaId: media.id }], audio: null } },
  });
  expect(patched.status()).toBe(200);

  await page.goto(`/control/${setlist.id}?start=1`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  const image = display.locator(`img[src*="${media.url}"]`);
  await expect(image.first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(display.getByText('Слово').first()).toBeVisible();
  await expect(image).toHaveCount(0);
  await page.keyboard.press('KeyI');
  await expect(image.first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Заставка/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('KeyI');
  await expect(image).toHaveCount(0);
  // без титулу картинка вступу слугує і логотипом
  await page.keyboard.press('KeyL');
  await expect(image.first()).toBeVisible();
  await page.keyboard.press('KeyL');
  await expect(image).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(image.first()).toBeVisible();
});
