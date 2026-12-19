import { expect, test } from '@playwright/test';
import { createSetlist, createSong, registerViaApi } from './helpers';

test('розкладка теми: поля, ширина, підкладка, обведення — зберігаються і рендеряться на екрані', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'layout');
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);
  const themes = (await (await page.request.get('/api/v1/themes')).json()) as Array<{ id: string }>;

  // редактор теми має нові повзунки
  await page.goto('/themes');
  for (const label of ['Поля з боків', 'Ширина текстового блоку', 'Підкладка під текстом', 'Обведення літер']) {
    await expect(page.getByText(label).first()).toBeVisible();
  }

  const patched = await page.request.patch(`/api/v1/themes/${themes[0]!.id}`, {
    data: { paddingX: 300, paddingY: 60, textWidth: 60, textAlign: 'left', plate: 0.5, textStroke: 3 },
  });
  expect(patched.status(), await patched.text()).toBe(200);

  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await page.getByRole('main', { name: 'Слайди' }).getByRole('button', { name: /Показати слайд 1/ }).click();
  const line = display.getByText('Рядок один').last();
  await expect(line).toBeVisible();
  const style = await line.evaluate((el) => {
    const text = el.parentElement!;
    const plate = text.parentElement!;
    const block = plate.parentElement!;
    return {
      stroke: getComputedStyle(text).webkitTextStrokeWidth,
      plateBg: getComputedStyle(plate).backgroundColor,
      plateWidth: plate.getBoundingClientRect().width / block.getBoundingClientRect().width,
      padding: getComputedStyle(block).paddingLeft,
      align: getComputedStyle(block).alignItems,
    };
  });
  expect(style.stroke).toBe('3px');
  expect(style.plateBg).toBe('rgba(0, 0, 0, 0.5)');
  expect(style.padding).toBe('300px');
  expect(style.align).toBe('flex-start');
  // блок 60 % від внутрішньої ширини: (1920-600)*0.6 / 1920 ≈ 0.41 від полотна
  expect(style.plateWidth).toBeGreaterThan(0.38);
  expect(style.plateWidth).toBeLessThan(0.45);
});

test('стиль елемента поверх теми та зворотний відлік', async ({ page, context }) => {
  const account = await registerViaApi(page.request, 'item-style');
  const song = await createSong(page.request);
  const soon = new Date(Date.now() + 90_000).toISOString();
  const setlist = await createSetlist(page.request, [
    { type: 'SONG', songId: song.id, style: { fontSize: 100, uppercase: true, plate: 0.3 } },
    { type: 'COUNTDOWN', title: 'До початку', countdownTo: soon },
  ]);
  const items = (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()) as {
    items: Array<{ style: unknown; countdownTo: string | null }>;
  };
  expect(items.items[0]!.style).toEqual({ fontSize: 100, uppercase: true, plate: 0.3 });
  expect(items.items[1]!.countdownTo).toBe(soon);

  // редактор: кнопка «Стиль» з позначкою «свій»; діалог показує прев'ю і «Скинути до теми»
  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: 'Розгорнути всі' }).click();
  await page.getByRole('button', { name: 'Стиль свій' }).click();
  await expect(page.getByRole('dialog', { name: /Стиль: Тестова пісня/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Скинути до теми' })).toBeEnabled();
  await page.getByRole('button', { name: 'Готово' }).click();
  await expect(page.getByLabel('Відлік до')).toBeVisible();

  // показ: пісня — великими літерами, розмір 100; відлік — цифри йдуть
  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  const grid = page.getByRole('main', { name: 'Слайди' });
  await grid.getByRole('button', { name: /Показати слайд 1/ }).click();
  const line = display.getByText('Рядок один').last();
  await expect(line).toBeVisible();
  expect(await line.evaluate((el) => getComputedStyle(el.parentElement!).textTransform)).toBe('uppercase');
  expect(await line.evaluate((el) => parseFloat(getComputedStyle(el.parentElement!).fontSize))).toBe(100);

  await page.getByRole('navigation', { name: 'Сетліст' }).getByText('До початку').click();
  await grid.getByRole('button', { name: /Показати слайд 1/ }).click();
  const timer = display.getByText(/^0?1:[0-5]\d$/);
  await expect(timer).toBeVisible();
  const first = await timer.textContent();
  await expect.poll(async () => display.getByText(/^0?1:[0-5]\d$/).textContent(), { timeout: 3000 }).not.toBe(first);
  await expect(display.getByText('До початку')).toBeVisible();
});

test('генератор заставок: боке → «Фони», QR-слайд із підписом', async ({ page }) => {
  await registerViaApi(page.request, 'generator');
  await page.goto('/media');
  await page.getByRole('button', { name: 'Згенерувати' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Згенерувати заставку' });
  await dialog.getByLabel('Стиль заставки').selectOption('stars');
  await dialog.getByLabel('Палітра Захід').click();
  await dialog.getByPlaceholder('Ласкаво просимо!').fill('Ласкаво просимо');
  // полотно справді намальоване (не чорне)
  await expect
    .poll(() =>
      dialog.locator('canvas').evaluate((c: HTMLCanvasElement) => {
        const ctx = c.getContext('2d')!;
        const px = ctx.getImageData(c.width / 2, 120, 1, 1).data;
        return px[0]! + px[1]! + px[2]!;
      }),
    )
    .toBeGreaterThan(30);
  await dialog.getByRole('button', { name: 'Зберегти у «Фони»' }).click();
  await expect(page.getByText('Збережено у «Фони»')).toBeVisible();
  await expect(page.getByText(/Ласкаво просимо — \d+\.png/)).toBeVisible();
  await expect(page.getByText('1920×1080', { exact: false }).first()).toBeVisible();

  // QR-слайд
  await page.getByRole('button', { name: 'Згенерувати' }).first().click();
  await dialog.getByLabel('Стиль заставки').selectOption('qr');
  await dialog.getByPlaceholder('https://… або номер картки').fill('https://example.com/donate');
  await dialog.getByPlaceholder('Пожертви на служіння').fill('Пожертви');
  await expect
    .poll(() =>
      dialog.locator('canvas').evaluate((c: HTMLCanvasElement) => {
        const ctx = c.getContext('2d')!;
        // центр QR-плашки — білий або чорний модуль
        const px = ctx.getImageData(c.width / 2, 140, 1, 1).data;
        return px[0] === px[1] && px[1] === px[2];
      }),
    )
    .toBe(true);
  await dialog.getByRole('button', { name: 'Зберегти у «Фони»' }).click();
  await expect(page.getByText(/Пожертви — \d+\.png/)).toBeVisible();
});
