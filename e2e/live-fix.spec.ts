import { expect, test } from '@playwright/test';
import { createSetlist, createSong, registerViaApi } from './helpers';

test('під час показу: розмір тексту ±, збереження в тему, виправлення слів без втрати позиції', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'live-fix');
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);

  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  const grid = page.getByRole('main', { name: 'Слайди' });
  await grid.getByRole('button', { name: /Показати слайд 1/ }).click();
  await expect(display.getByText('Рядок один')).toBeVisible();

  const fontSize = () =>
    display
      .getByText('Рядок один')
      .last()
      .evaluate((el) => parseFloat(getComputedStyle(el.parentElement!).fontSize));
  const percent = page.getByRole('button', { name: /Розмір тексту \d+%/ });
  const base = await fontSize();
  expect(base).toBeGreaterThan(30);

  // клавіші + + → 120 %, 0 → як у темі
  await page.keyboard.press('Equal');
  await page.keyboard.press('Equal');
  await expect(percent).toHaveText('120%');
  await expect.poll(fontSize).toBeCloseTo(base * 1.2, 0);
  await page.keyboard.press('Digit0');
  await expect(percent).toHaveText('100%');
  await expect.poll(fontSize).toBeCloseTo(base, 0);

  // кнопка A+ і «Зберегти в тему»: масштаб стає розміром теми, на екрані нічого не стрибає
  await page.getByRole('button', { name: 'Більший текст' }).click();
  await expect(percent).toHaveText('110%');
  await page.getByRole('button', { name: 'Зберегти в тему' }).click();
  await expect(page.getByText(/збережено в тему/)).toBeVisible();
  await expect(percent).toHaveText('100%');
  await expect.poll(fontSize, { timeout: 10_000 }).toBeCloseTo(base * 1.1, 0);
  const themes = (await (await page.request.get('/api/v1/themes')).json()) as Array<{
    fontSize: number;
  }>;
  expect(themes[0]!.fontSize).toBe(Math.round(64 * 1.1));

  // виправлення слів: стоїмо на куплеті 2 (слайд 3), приспів перед ним стає довшим
  await grid.getByRole('button', { name: /Показати слайд 3/ }).click();
  await expect(display.getByText('Рядок три')).toBeVisible();
  await page.getByRole('button', { name: 'Виправити текст' }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Текст: Приспів')
    .fill('Приспів раз\nПриспів два\nПриспів три\nПриспів чотири\nПриспів пʼять');
  await dialog.getByLabel('Текст: Куплет 2').fill('Рядок три виправлений\nРядок чотири');
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('Збережено — екран оновлено')).toBeVisible();

  // дека перебудована (приспів тепер 2 слайди), але екран лишився на куплеті 2 — з новим текстом
  await expect(display.getByText('Рядок три виправлений')).toBeVisible();
  await expect(grid.getByRole('button', { name: /Показати слайд \d+: Куплет 2/ })).toHaveAttribute(
    'aria-current',
    'true',
  );
  // приспів тепер займає кілька слайдів
  await expect
    .poll(() => grid.getByRole('button', { name: /Показати слайд/ }).count())
    .toBeGreaterThan(4);
  await page.keyboard.press('ArrowLeft');
  await expect(display.getByText('Приспів пʼять')).toBeVisible();
});
