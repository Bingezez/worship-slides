import { expect, test, type Page } from '@playwright/test';
import { createSetlist, createSong, registerViaApi } from './helpers';

const items = (page: Page) => page.getByLabel('Елементи сетліста');
const bar = (page: Page) => page.getByLabel('Швидке додавання до сценарію');
const options = (page: Page) =>
  page.getByRole('listbox', { name: 'Збіги в бібліотеці' }).getByRole('option');

test.describe('швидке складання сценарію', () => {
  test('назва + Enter додає пісню з бібліотеки, фокус лишається в рядку', async ({ page }) => {
    await registerViaApi(page.request, 'scenario');
    for (const title of ['Адонай', 'Величаємо', 'Дотик неба'])
      await createSong(page.request, title);
    const setlist = await createSetlist(page.request, []);
    await page.goto(`/setlists/${setlist.id}`);

    await bar(page).fill('велич');
    await expect(options(page).filter({ hasText: 'Величаємо' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(items(page).getByText('Величаємо')).toBeVisible();
    await expect(bar(page)).toHaveValue('');
    await expect(bar(page)).toBeFocused();

    // одразу наступна; стрілками можна вибрати інший збіг
    await page.keyboard.type('а');
    await expect(options(page).first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(items(page).locator('.truncate.font-medium')).toHaveCount(2);

    await bar(page).fill('дотик');
    await options(page).filter({ hasText: 'Дотик неба' }).click();
    await expect(items(page).getByText('Дотик неба')).toBeVisible();
    await expect(page.getByText('Збережено')).toBeVisible();

    // після перезавантаження порядок збережено
    await page.reload();
    const titles = await items(page).locator('.truncate.font-medium').allInnerTexts();
    expect(titles[0]).toBe('Величаємо');
    expect(titles[2]).toBe('Дотик неба');
  });

  test('вставлений перелік назв додається по порядку; чого немає — позначено', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await registerViaApi(page.request, 'scenario-list');
    for (const title of ['Адонай', 'Величаємо', 'Дотик неба'])
      await createSong(page.request, title);
    const setlist = await createSetlist(page.request, []);
    await page.goto(`/setlists/${setlist.id}`);

    await page.evaluate(() =>
      navigator.clipboard.writeText('Дотик неба\nАдонай\nНемає такої пісні\nВеличаємо'),
    );
    await bar(page).focus();
    await page.keyboard.press('ControlOrMeta+V');

    await expect(items(page).getByText('Величаємо')).toBeVisible();
    await expect(items(page).getByText(/«Немає такої пісні» не знайдено/)).toBeVisible();
    const rows = await items(page)
      .locator('> div > div, [class*="space-y-2"] > div')
      .allInnerTexts();
    const order = ['Дотик неба', 'Адонай', 'Немає такої пісні', 'Величаємо'].map((t) =>
      rows.findIndex((r) => r.includes(t)),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((i) => i >= 0)).toBe(true);

    // незнайдений рядок не зберігається на сервері
    await expect(page.getByText('Збережено')).toBeVisible();
    const saved = (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()) as {
      items: Array<{ song: { title: string } }>;
    };
    expect(saved.items.map((i) => i.song.title)).toEqual(['Дотик неба', 'Адонай', 'Величаємо']);

    await page.getByRole('button', { name: 'Прибрати рядок 3' }).click();
    await expect(items(page).getByText(/не знайдено/)).toHaveCount(0);
  });

  test('вставлений текст пісні імпортується у фоні, а рядок тримає місце', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await registerViaApi(page.request, 'scenario-text');
    await createSong(page.request, 'Адонай');
    const setlist = await createSetlist(page.request, []);
    await page.goto(`/setlists/${setlist.id}`);

    await page.evaluate(() =>
      navigator.clipboard.writeText(
        'Нова пісня з буфера\n\nКуплет 1:\nПерший рядок нової пісні\nДругий рядок\n\nПриспів:\nАлілуя, амінь',
      ),
    );
    await bar(page).focus();
    await page.keyboard.press('ControlOrMeta+V');
    // не чекаючи імпорту, додаємо наступну з бібліотеки
    await bar(page).fill('адонай');
    await page.keyboard.press('Enter');

    await expect(items(page).getByText('Нова пісня з буфера', { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText('Збережено')).toBeVisible();
    const saved = (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()) as {
      items: Array<{ song: { title: string } }>;
    };
    expect(saved.items.map((i) => i.song.title)).toEqual(['Нова пісня з буфера', 'Адонай']);
  });
});
