import { expect, test } from '@playwright/test';
import { createSetlist, createSong, registerViaApi } from './helpers';

/** WAV із тоном: без зовнішніх файлів. */
function wav(seconds: number): Buffer {
  const rate = 8000;
  const samples = rate * seconds;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    buffer.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 8000), 44 + i * 2);
  return buffer;
}

test('музика: завантаження, налаштування, показ під слайдами, пульт', async ({ page, context }) => {
  const account = await registerViaApi(page.request, 'audio');
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [
    { type: 'SONG', songId: song.id },
    { type: 'TEXT', title: 'Друге', text: 'Друге оголошення' },
    { type: 'TEXT', title: 'Третє', text: 'Третє оголошення' },
  ]);
  const read = async () =>
    (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()) as {
      items: Array<{ type: string; audio: Record<string, unknown> | null }>;
    };

  // музика на пісні: вибір, завантаження, «грає до»
  await page.goto(`/setlists/${setlist.id}`);
  const list = page.getByLabel('Елементи сетліста');
  await list
    .getByRole('button', { name: /Тестова пісня/ })
    .first()
    .click();
  await list.getByRole('button', { name: 'Вибрати музику' }).click();
  await page
    .getByTestId('audio-file')
    .setInputFiles({ name: 'Фон.wav', mimeType: 'audio/wav', buffer: wav(20) });
  await expect(list.getByText('Фон', { exact: true })).toBeVisible({ timeout: 20_000 });
  await list.getByLabel('Де грає музика').selectOption({ label: 'До кінця пункту «Друге»' });
  const handle = list.getByRole('slider', { name: 'Початок музики' });
  await handle.focus();
  await handle.press('ArrowRight');
  await handle.press('ArrowRight');
  await expect
    .poll(async () => (await read()).items[0]!.audio)
    .toMatchObject({ span: 2, start: 1 });
  await page.screenshot({ path: '.data/test-results/audio-editor.png', fullPage: true });

  // показ: перехоплюємо створені плеєри на екрані
  const display = await context.newPage();
  await display.addInitScript(() => {
    const made: HTMLAudioElement[] = [];
    (window as unknown as { made: HTMLAudioElement[] }).made = made;
    const Original = window.Audio;
    window.Audio = function (src?: string) {
      const el = new Original(src);
      made.push(el);
      return el;
    } as unknown as typeof Audio;
  });
  await page.goto(`/control/${setlist.id}?start=1`);
  await display.goto(`/display/${account.roomCode}`);
  await display.mouse.click(200, 200);
  const sound = () =>
    display.evaluate(() => {
      const el = (window as unknown as { made: HTMLAudioElement[] }).made.at(-1);
      return el ? { paused: el.paused, time: el.currentTime, volume: el.volume } : null;
    });
  await expect.poll(async () => (await sound())?.paused).toBe(false);
  await expect.poll(async () => (await sound())?.time ?? 0).toBeGreaterThan(1.2);
  const bar = page.getByRole('region', { name: 'Музика' });
  await expect(bar).toBeVisible();
  await page.screenshot({ path: '.data/test-results/audio-control.png' });

  // другий пункт — музика грає далі, без перезапуску
  const before = (await sound())!.time;
  await page.keyboard.press('ArrowDown');
  await expect(display.getByText('Друге оголошення').first()).toBeVisible();
  await page.waitForTimeout(500);
  const after = (await sound())!;
  expect(after.paused).toBe(false);
  expect(after.time).toBeGreaterThan(before);

  // пауза, гучність, пуск
  await page.keyboard.press('KeyP');
  await expect.poll(async () => (await sound())?.paused).toBe(true);
  await bar.getByRole('button', { name: 'Музика: пуск' }).click();
  await expect.poll(async () => (await sound())?.paused).toBe(false);
  await bar.getByLabel('Гучність музики').fill('0.3');
  await expect.poll(async () => Math.round(((await sound())?.volume ?? 0) * 100)).toBe(30);

  // після миші повзунок не має перехоплювати клавіші пульта
  await bar.getByLabel('Гучність музики').click();
  // третій пункт — музика стихла
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await sound())?.paused).toBe(true);
});

test('програма: вставка, копія, скасування, розділ, шаблон, власний вступ', async ({ page }) => {
  await registerViaApi(page.request, 'edit', { startSlide: true });
  const setlist = await createSetlist(page.request, [
    { type: 'TEXT', title: 'Перше', text: 'а' },
    { type: 'TEXT', title: 'Друге', text: 'б' },
  ]);
  const read = async () =>
    (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()) as {
      intro: { blocks: Array<{ type: string }> } | null;
      items: Array<{ id: string; type: string; title: string | null; duration: number | null }>;
    };
  const titles = async () => (await read()).items.map((i) => i.title ?? i.type);
  const original = (await read()).items[0]!.id;

  await page.goto(`/setlists/${setlist.id}`);
  const list = page.getByLabel('Елементи сетліста');
  await list.getByRole('button', { name: 'Вставити після елемента 1' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Розділ' }).click();
  await list.getByLabel('Назва розділу').fill('Прославлення');
  await expect.poll(titles).toEqual(['Перше', 'Прославлення', 'Друге']);

  await list.getByRole('button', { name: 'Копіювати елемент 1' }).click();
  await expect.poll(titles).toEqual(['Перше', 'Перше', 'Прославлення', 'Друге']);
  await list.getByRole('button', { name: 'Прибрати елемент 4' }).click();
  await expect.poll(titles).toEqual(['Перше', 'Перше', 'Прославлення']);
  await page.getByRole('button', { name: 'Скасувати зміну' }).click();
  await expect.poll(titles).toEqual(['Перше', 'Перше', 'Прославлення', 'Друге']);
  await page.getByRole('button', { name: 'Скасувати зміну' }).click();
  await expect.poll(titles).toEqual(['Перше', 'Прославлення', 'Друге']);
  await page.getByRole('button', { name: 'Повернути зміну' }).click();
  await expect.poll(titles).toEqual(['Перше', 'Перше', 'Прославлення', 'Друге']);
  expect((await read()).items[0]!.id).toBe(original);

  const duration = list.getByLabel('Тривалість елемента 1');
  await duration.fill('5:30');
  await duration.press('Enter');
  await expect.poll(async () => (await read()).items[0]!.duration).toBe(330);
  await expect(list.getByText(/разом 5:30/)).toBeVisible();

  await list.getByRole('button', { name: /Стартовий слайд/ }).click();
  await list.getByRole('radio', { name: 'Власний для цієї програми' }).click();
  await list.getByRole('button', { name: 'Відлік', exact: true }).click();
  await expect
    .poll(async () => (await read()).intro?.blocks.map((b) => b.type))
    .toEqual(['title', 'countdown']);
  await page.screenshot({ path: '.data/test-results/intro-editor.png', fullPage: true });

  await page.getByRole('button', { name: 'Зберегти як шаблон' }).click();
  await expect(page.getByText(/Збережено як шаблон/)).toBeVisible();
  await page.goto('/setlists');
  await page.getByRole('tab', { name: /Шаблони/ }).click();
  await page.getByRole('button', { name: 'Створити з шаблону' }).click();
  await page.getByRole('dialog').getByLabel('Назва').fill('З шаблону');
  await page.getByRole('dialog').getByRole('button', { name: 'Створити' }).click();
  await page.waitForURL(/\/setlists\/c/);
  await expect(page.getByLabel('Назва служіння')).toHaveValue('З шаблону');
  await expect(page.getByLabel('Назва розділу')).toHaveValue('Прославлення');
  await expect(page.getByText('Вступ (власний)')).toBeVisible();
});

test('програма з нотаток: вставка текстом, пропуск, заміна піснею', async ({ page }) => {
  await registerViaApi(page.request, 'notes');
  await createSong(page.request, 'Тобі за все слава');
  const other = await createSong(page.request, 'Скажу Ісус');
  const setlist = await createSetlist(page.request, []);
  const read = async () =>
    (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items as Array<{
      type: string;
      title: string | null;
      songId: string | null;
      duration: number | null;
      skipped: boolean;
    }>;
  await page.goto(`/setlists/${setlist.id}`);
  const bar = page.getByLabel('Швидке додавання до сценарію');
  await bar.fill('Прославлення:\n1. Тобі за все слава\n2. Скажу\nТворчість:\n3. Аня руханка (3хв)');
  await bar.press('Enter');
  await expect
    .poll(async () => (await read()).map((i) => i.type))
    .toEqual(['HEADER', 'SONG', 'TEXT', 'HEADER', 'TEXT']);
  expect((await read())[4]!.duration).toBe(180);

  await page.getByRole('button', { name: 'Пропустити елемент 5' }).click();
  await expect.poll(async () => (await read())[4]!.skipped).toBe(true);

  await page.getByRole('button', { name: 'Скажу', exact: true }).click();
  await page.getByRole('button', { name: 'Замінити піснею' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Швидке додавання до сценарію').fill('Скажу Ісус');
  await dialog
    .getByRole('option', { name: /Скажу Ісус/ })
    .getByRole('button')
    .click();
  await expect.poll(async () => (await read())[2]?.songId).toBe(other.id);

  // пропущений пункт у показ не потрапляє
  await page.goto(`/control/${setlist.id}?start=1`);
  const nav = page.getByRole('navigation', { name: 'Сетліст' });
  await expect(nav.getByText('Скажу Ісус')).toBeVisible();
  await expect(nav.getByText('Аня руханка')).toHaveCount(0);
});

test('надійність: дві вкладки не затирають одна одну, порожнє Писання не блокує збереження', async ({
  page,
  context,
}) => {
  await registerViaApi(page.request, 'stale');
  const setlist = await createSetlist(page.request, [{ type: 'TEXT', title: 'Перше', text: '' }]);
  const titles = async () =>
    (
      (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items as Array<{
        title: string | null;
        type: string;
      }>
    ).map((i) => i.title ?? i.type);
  const add = (p: typeof page, name: string) =>
    p.getByRole('complementary').getByRole('button', { name }).click();
  await page.goto(`/setlists/${setlist.id}`);
  const second = await context.newPage();
  await second.goto(`/setlists/${setlist.id}`);
  await expect(second.getByRole('button', { name: 'Перше', exact: true })).toBeVisible();

  await add(page, 'Писання');
  await add(page, 'Розділ');
  await expect.poll(titles).toEqual(['Перше', 'SCRIPTURE', 'HEADER']);
  await add(second, 'Оголошення');
  await expect(second.getByText(/змінили в іншому вікні/)).toBeVisible();
  expect(await titles()).toEqual(['Перше', 'SCRIPTURE', 'HEADER']);
});

test('YouTube: чуже посилання відхиляється; Telegram пояснює налаштування', async ({ page }) => {
  await registerViaApi(page.request, 'yt');
  await page.goto('/media');
  await page.getByLabel('Посилання на YouTube').fill('http://127.0.0.1/');
  await page.getByRole('button', { name: 'Взяти аудіо' }).click();
  await expect(page.getByText(/Вставте посилання на YouTube або на пісню в Spotify/)).toBeVisible();
  const res = await page.request.post('/api/v1/import/audio', {
    data: { url: 'http://127.0.0.1/' },
  });
  expect(res.status()).toBe(400);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Аудіо з Telegram' })).toBeVisible();
});

test('назва для ведучого і зміст на екрані — різне', async ({ page, context }) => {
  const account = await registerViaApi(page.request, 'names', { startSlide: true });
  const song = await createSong(page.request, 'Пісня');
  const setlist = await createSetlist(page.request, [
    { type: 'TEXT', title: 'Богдан вірш', text: 'Хто казку вигадав' },
    { type: 'TEXT', title: 'Аня руханка', text: '', showTitle: false },
    { type: 'SONG', songId: song.id, title: 'Гурт: вихід' },
  ]);
  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: 'Аня руханка', exact: true }).click();
  await expect(page.getByRole('switch', { name: /показувати на екрані назву/ })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.goto(`/control/${setlist.id}?start=1`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  const now = page.getByTestId('live-name');
  await expect(page.getByTestId('next-name')).toHaveText('1. Богдан вірш');
  await page.keyboard.press('ArrowDown');
  await expect(now).toHaveText('1. Богдан вірш');
  await expect(display.getByText('Хто казку вигадав').first()).toBeVisible();
  await expect(display.getByText('Богдан вірш')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(now).toHaveText('2. Аня руханка');
  await expect(display.getByText('Хто казку вигадав')).toHaveCount(0);
  await expect(display.getByText('Аня руханка')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(now).toHaveText('3. Гурт: вихід');
  await expect(display.getByText('Рядок один').first()).toBeVisible();
  await expect(display.getByText('Гурт: вихід')).toHaveCount(0);
});

test('нова програма зі вставленого списку', async ({ page }) => {
  await registerViaApi(page.request, 'paste');
  await createSong(page.request, 'Тобі за все слава');
  await page.goto('/setlists');
  await page.getByRole('button', { name: 'Нове служіння' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Програма текстом')
    .fill(
      'Квартирник 03.12\n\nПрославлення:\n1. Тобі за все слава\n2. Скажу Ісус\nТворчість:\n3. Аня руханка (3хв)',
    );
  await expect(dialog.getByLabel('Назва', { exact: true })).toHaveValue('Квартирник 03.12');
  await expect(dialog.getByLabel('Дата і час')).toHaveValue(/-12-03T/);
  await dialog.getByRole('button', { name: 'Створити' }).click();
  await page.waitForURL(/\/setlists\/c/);
  const id = page.url().split('/').pop()!;
  type Item = {
    type: string;
    title: string | null;
    duration: number | null;
    song: { title: string } | null;
  };
  const items = async () =>
    ((await (await page.request.get(`/api/v1/setlists/${id}`)).json()).items as Item[]).map(
      (i) => `${i.type}:${i.song?.title ?? i.title}${i.duration ? `:${i.duration}` : ''}`,
    );
  await expect
    .poll(items)
    .toEqual([
      'HEADER:Прославлення',
      'SONG:Тобі за все слава',
      'TEXT:Скажу Ісус',
      'HEADER:Творчість',
      'TEXT:Аня руханка:180',
    ]);
  // перезавантаження не додає пункти вдруге
  await page.reload();
  await expect(page.getByLabel('Назва розділу').first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await items()).toHaveLength(5);
});

test('вступ: спільний для всіх програм — порядок слайдів, вміст, копія', async ({ page }) => {
  await registerViaApi(page.request, 'intro', { startSlide: true });
  const setlist = await createSetlist(page.request, [{ type: 'TEXT', title: 'А', text: 'а' }]);
  const team = async () =>
    (await (await page.request.get('/api/v1/team')).json()).intro as {
      blocks: Array<{ type: string; title?: string; text?: string }>;
    } | null;
  await page.goto(`/setlists/${setlist.id}`);
  const list = page.getByLabel('Елементи сетліста');
  await list.getByRole('button', { name: /Стартовий слайд/ }).click();
  await list.getByRole('button', { name: 'Редагувати слайди вступу' }).click();
  await expect.poll(async () => (await team())?.blocks.map((b) => b.type)).toEqual(['title']);

  await list.getByRole('button', { name: 'Відлік', exact: true }).click();
  await list.getByRole('button', { name: 'Текст', exact: true }).click();
  await list.getByLabel('Текст вступу').fill('Ласкаво просимо');
  await expect
    .poll(async () => (await team())?.blocks.map((b) => b.type))
    .toEqual(['title', 'countdown', 'text']);
  // текст — на початок, двома натисканнями «раніше»
  await list.getByRole('button', { name: 'Слайд вступу 3: раніше' }).click();
  await list.getByRole('button', { name: 'Слайд вступу 2: раніше' }).click();
  await expect
    .poll(async () => (await team())?.blocks.map((b) => b.type))
    .toEqual(['text', 'title', 'countdown']);
  // вміст іншого слайда: вибрати й змінити
  await list.getByRole('button', { name: 'Слайд вступу 2: Титул' }).click();
  await list.getByLabel('Заголовок вступу', { exact: true }).fill('Молодіжка');
  await expect.poll(async () => (await team())?.blocks[1]?.title).toBe('Молодіжка');
  await list.getByRole('button', { name: 'Слайд вступу 3: копія' }).click();
  await list.getByRole('button', { name: 'Прибрати слайд вступу 4' }).click();
  await expect.poll(async () => (await team())?.blocks.length).toBe(3);
  await page.screenshot({ path: '.data/test-results/intro-strip.png', fullPage: true });

  // показ починається з цих слайдів у цьому порядку
  await page.goto(`/control/${setlist.id}?start=1`);
  await expect(page.getByRole('button', { name: /Показати слайд/ })).toHaveCount(3);
  await expect(
    page.getByRole('main', { name: 'Слайди' }).getByText('Ласкаво просимо').first(),
  ).toBeVisible();
});
