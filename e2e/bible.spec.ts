import { expect, test, type APIRequestContext } from '@playwright/test';
import { createSetlist, createSong, registerViaApi, waitJob } from './helpers';

/** Переклад спільний для сервера: встановлюємо, якщо ще немає (≈ 20 МБ, кілька секунд). */
async function ensureTranslation(request: APIRequestContext, id = 'UBIO') {
  const list = (await (await request.get('/api/v1/bible/translations')).json()) as Array<{
    id: string;
    installed: boolean;
  }>;
  if (list.find((t) => t.id === id)?.installed) return;
  const { jobId } = (await (
    await request.post('/api/v1/bible/translations/install', { data: { id } })
  ).json()) as { jobId: string };
  const job = await waitJob<{ status: string; error: string | null }>(
    request,
    `/api/v1/import/jobs/${jobId}`,
    180_000,
  );
  expect(job.status, job.error ?? '').toBe('done');
}

test('Писання: вірші за посиланням на екрані, редактор із прев\'ю, пошук за словами', async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const account = await registerViaApi(page.request, 'bible');
  await ensureTranslation(page.request);

  const passage = (await (
    await page.request.get(`/api/v1/bible/passage?translation=UBIO&ref=${encodeURIComponent('Ів 3:16-17')}`)
  ).json()) as { reference: string; verses: Array<{ verse: number; text: string }> };
  expect(passage.reference).toBe('Від Івана 3:16-17');
  expect(passage.verses.map((v) => v.verse)).toEqual([16, 17]);
  expect(passage.verses[0]!.text).toContain('Так бо Бог полюбив світ');

  const setlist = await createSetlist(page.request, [
    {
      type: 'SCRIPTURE',
      scripture: { translation: 'UBIO', reference: 'Ів 3:16-17; Пс 22:1-3', versesPerSlide: 1 },
    },
  ]);

  // редактор: посилання, переклад і прев'ю перших віршів
  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: 'Розгорнути всі' }).click();
  await expect(page.getByLabel('Посилання на Писання')).toHaveValue('Ів 3:16-17; Пс 22:1-3');
  await expect(page.getByText('Від Івана 3:16-17; Псалми 22:1-3')).toBeVisible();
  await expect(page.getByText(/Так бо Бог полюбив світ/)).toBeVisible();

  // пошук за словами підставляє посилання
  await page.getByRole('button', { name: 'Знайти' }).click();
  await page.getByLabel('Пошук у Біблії').fill('Господь то мій Пастир');
  await page.getByRole('button', { name: 'Шукати' }).click();
  await page.getByRole('button', { name: /Псалми 23:1/ }).click();
  await expect(page.getByLabel('Посилання на Писання')).toHaveValue('Псалми 23:1');
  await expect(page.getByText('Збережено')).toBeVisible();

  // показ: по одному віршу на слайд, з номером не показується (один вірш), підпис із перекладом
  await page.request.put(`/api/v1/setlists/${setlist.id}/items`, {
    data: {
      items: [
        {
          type: 'SCRIPTURE',
          scripture: { translation: 'UBIO', reference: 'Ів 3:16-17; Пс 22:1-3', versesPerSlide: 1 },
        },
      ],
    },
  });
  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  const grid = page.getByRole('main', { name: 'Слайди' });
  await expect(grid.getByRole('button', { name: /Показати слайд/ })).toHaveCount(5);
  await grid.getByRole('button', { name: /Показати слайд 1/ }).click();
  await expect(display.getByText(/Так бо Бог полюбив світ/)).toBeVisible();
  await expect(display.getByText('Ів. 3:16 · Огієнко (1962)')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Ів. 3:17 · Огієнко (1962)')).toBeVisible();

  // авто-групування: короткі вірші по кілька на слайд, з номерами
  await page.request.put(`/api/v1/setlists/${setlist.id}/items`, {
    data: {
      items: [
        { type: 'SCRIPTURE', scripture: { translation: 'UBIO', reference: 'Пс 23', versesPerSlide: 0 } },
      ],
    },
  });
  await expect(grid.getByRole('button', { name: /Показати слайд/ })).not.toHaveCount(5);
  await grid.getByRole('button', { name: /Показати слайд 1/ }).click();
  await expect(display.getByText(/Пс\. 23:1-\d · Огієнко/)).toBeVisible();
  await expect(display.locator('sup').first()).toHaveText('1');

  // Налаштування: картка «Біблія» показує встановлений переклад
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Біблія' })).toBeVisible();
  await expect(page.getByText('Огієнко (1962)')).toBeVisible();
  await expect(page.getByText('Встановлено').first()).toBeVisible();
});

test('типи служінь: молодіжне зі своїм часом, лого-текстом і темою', async ({ page, context }) => {
  const account = await registerViaApi(page.request, 'profiles', { startSlide: true });
  const song = await createSong(page.request);
  const themes = (await (await page.request.get('/api/v1/themes')).json()) as Array<{ id: string }>;
  const youthTheme = await (
    await page.request.post('/api/v1/themes', { data: { name: 'Молодіжна', fontSize: 72 } })
  ).json();

  // Налаштування → Типи служінь: створити «Молодіжне», субота 18:00
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Додати тип служіння' }).click();
  const dialog = page.getByRole('dialog', { name: 'Новий тип служіння' });
  await dialog.getByPlaceholder('Молодіжне служіння').fill('Молодіжне');
  await dialog.getByLabel('День тижня').selectOption('6');
  await dialog.getByLabel('Час').fill('18:00');
  await dialog.getByLabel('Тема оформлення').selectOption(youthTheme.id);
  await dialog.getByPlaceholder('Молодіжка · субота 18:00').fill('Молодіжка · субота 18:00');
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('Субота · 18:00 · Молодіжна')).toBeVisible();

  // Нове служіння: вибір типу підставляє назву й найближчу суботу 18:00
  await page.goto('/setlists');
  await page.getByRole('button', { name: 'Нове служіння' }).first().click();
  await page.getByRole('radio', { name: 'Молодіжне' }).click();
  await expect(page.getByLabel('Назва')).toHaveValue('Молодіжне');
  const value = await page.getByLabel('Дата і час').inputValue();
  expect(value.endsWith('T18:00')).toBe(true);
  expect(new Date(value).getDay()).toBe(6);
  await page.getByRole('button', { name: 'Створити' }).click();
  await expect(page).toHaveURL(/\/setlists\/[a-z0-9]+$/);
  const setlistId = page.url().split('/').pop()!;
  await page.request.put(`/api/v1/setlists/${setlistId}/items`, {
    data: { items: [{ type: 'SONG', songId: song.id }] },
  });

  // список: позначка типу та фільтр
  await page.goto('/setlists');
  const chips = page.getByLabel('Фільтр за типом');
  await chips.getByRole('button', { name: 'Молодіжне' }).click();
  await expect(chips.getByRole('button', { name: 'Молодіжне' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: /Молодіжне/ }).first()).toBeVisible();

  // показ: титульний слайд з текстом профілю, тема профілю (72px) для пісні
  await page.goto(`/control/${setlistId}?start=1`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await expect(display.getByText('Молодіжка · субота 18:00')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  const line = display.getByText('Рядок один').last();
  await expect(line).toBeVisible();
  expect(await line.evaluate((el) => parseFloat(getComputedStyle(el.parentElement!).fontSize))).toBe(72);
  expect(themes.length).toBeGreaterThan(0);
});
