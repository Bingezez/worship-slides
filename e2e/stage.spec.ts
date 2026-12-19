import { expect, test } from '@playwright/test';
import { createSetlist, registerViaApi } from './helpers';

test('екран для співаків: слова, що далі, ноти, тональність; глядачам цього не видно', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'stage');
  const created = await page.request.post('/api/v1/songs', {
    data: {
      title: 'Пісня з нотами',
      key: 'G',
      tempo: 72,
      sections: [
        { code: 'V1', type: 'VERSE', label: 'Куплет 1', lines: ['Рядок один', 'Рядок два'] },
        { code: 'C', type: 'CHORUS', label: 'Приспів', lines: ['Приспів раз', 'Приспів два'] },
      ],
      order: ['V1', 'C'],
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const song = (await created.json()) as { id: string };
  const setlist = await createSetlist(page.request, [
    { type: 'SONG', songId: song.id, stage: { notes: 'Am  F  C  G\nЗаспівує Аня', mediaId: null } },
    { type: 'TEXT', title: 'Слово', text: 'Текст слова' },
  ]);

  // редактор: підказки видно в пункті й можна змінити
  await page.goto(`/setlists/${setlist.id}`);
  await page
    .getByLabel('Елементи сетліста')
    .getByRole('button', { name: /^Пісня з нотами/ })
    .click();
  const notes = page.getByLabel('Підказки для співаків');
  await expect(notes).toHaveValue(/Заспівує Аня/);
  await notes.fill('Am  F  C  G\nЗаспівує Марк');
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items[0].stage
          ?.notes,
    )
    .toContain('Марк');

  await page.goto(`/control/${setlist.id}?start=1`);
  const stage = await context.newPage();
  await stage.goto(`/stage/${account.roomCode}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);

  await expect(stage.getByTestId('stage-name')).toHaveText('1. Пісня з нотами');
  await expect(stage.getByTestId('stage-now')).toContainText('Рядок один');
  await expect(stage.getByTestId('stage-next')).toContainText('Приспів раз');
  await expect(stage.getByTestId('stage-next')).toContainText('Приспів');
  await expect(stage.getByTestId('stage-notes')).toContainText('Заспівує Марк');
  await expect(stage.getByText('G · 72 BPM')).toBeVisible();
  await expect(stage.getByTestId('stage-upcoming')).toContainText('2. Слово');
  await stage.screenshot({ path: '.data/test-results/stage.png' });
  await expect(stage.getByText('Куплет 1', { exact: true })).toBeVisible();
  // глядачі бачать лише слова
  await expect(display.getByText('Рядок один').first()).toBeVisible();
  await expect(display.getByText('Заспівує Марк')).toHaveCount(0);
  // пульт знає, що співаки підключені; екран для співаків не рахується як екран для всіх
  await expect(page.getByText('Співаки бачать')).toBeVisible();
  await display.close();
  await expect(page.getByText('Екран не підключено')).toBeVisible();

  await page.keyboard.press('ArrowRight');
  await expect(stage.getByTestId('stage-now')).toContainText('Приспів раз');
  await expect(stage.getByTestId('stage-next')).toContainText('→ 2. Слово');
  await page.keyboard.press('KeyB');
  await expect(stage.getByText('Глядачі зараз бачать чорний екран')).toBeVisible();
  await expect(stage.getByTestId('stage-now')).toContainText('Приспів раз');
  // клікер у вікні співаків теж перемикає слайди
  await stage.keyboard.press('ArrowRight');
  await expect(stage.getByTestId('stage-name')).toHaveText('2. Слово');
  await expect(stage.getByTestId('stage-notes')).toHaveCount(0);
  await expect(stage.getByTestId('stage-upcoming')).toContainText('кінець програми');

  // налаштування: що бачать співаки
  await page.getByRole('button', { name: 'Екрани' }).click();
  const dialog = page.getByRole('dialog', { name: 'Екрани' });
  await expect(dialog.getByText(new RegExp(`/stage/${account.roomCode}`))).toBeVisible();
  await dialog.getByRole('switch', { name: 'Наступний слайд' }).click();
  await expect(stage.getByTestId('stage-next')).toHaveCount(0);
  await dialog.getByRole('switch', { name: 'Годинник' }).click();
  await expect(stage.getByLabel('Годинник')).toHaveCount(0);
});

test('акорди: вставити текст з акордами → жовті над словами у співаків, зі зміною тональності', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'chords');
  const created = await page.request.post('/api/v1/songs', {
    data: {
      title: 'З акордами',
      key: 'Am',
      sections: [
        { code: 'V1', type: 'VERSE', label: 'Куплет 1', lines: ['Рядок один', 'Рядок два'] },
      ],
      order: ['V1'],
    },
  });
  const song = (await created.json()) as { id: string };
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);

  await page.goto(`/setlists/${setlist.id}`);
  const list = page.getByLabel('Елементи сетліста');
  await list.getByRole('button', { name: /^З акордами/ }).click();
  await list.getByRole('button', { name: 'Додати акорди' }).click();
  const dialog = page.getByRole('dialog', { name: /Акорди/ });
  await dialog.getByLabel('Текст з акордами').fill('Am      F\nРядок один\nC   E\nРядок два');
  await expect(dialog.getByText('Знайдено рядків з акордами: 2')).toBeVisible();
  await dialog.getByRole('button', { name: 'Розкласти по рядках' }).click();
  // акорди можна виправити вручну над будь-яким рядком
  const second = dialog.getByLabel('Акорди: Рядок два');
  await expect(second).toHaveValue('C E');
  await second.fill('C G');
  await dialog.getByRole('button', { name: 'Зберегти акорди' }).click();
  await expect(page.getByText('Акорди збережено: 2 з 2 рядків пісні.')).toBeVisible();
  await expect(list.getByRole('button', { name: 'Редагувати акорди' })).toBeVisible();
  await list.getByLabel('Тональність').selectOption('2');
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items[0]
          .transpose,
    )
    .toBe(2);

  await page.goto(`/control/${setlist.id}?start=1`);
  const stage = await context.newPage();
  await stage.goto(`/stage/${account.roomCode}`);
  // пульт: акорди видно під слайдами, і їх можна швидко виправити
  await expect(page.getByTestId('slide-chords').first()).toContainText('Bm G');
  await page.getByRole('button', { name: 'Акорди', exact: true }).click();
  const quick = page.getByRole('dialog', { name: /Акорди/ });
  await quick.getByLabel('Акорди: Рядок один').fill('Am Dm');
  await quick.getByRole('button', { name: 'Зберегти акорди' }).click();
  await expect(page.getByTestId('slide-chords').first()).toContainText('Bm Em');
  const chords = stage.getByTestId('stage-chords');
  await expect(chords).toHaveText(['Bm Em', 'D A']);
  // пульт: сховати акорди співакам одним натисканням і повернути
  const toggle = page.getByRole('button', { name: /Акорди співакам/ });
  await toggle.click();
  await expect(chords).toHaveCount(0);
  await expect(stage.getByTestId('stage-now')).toContainText('Рядок один');
  await toggle.click();
  await expect(chords).toHaveCount(2);
  // для окремої пісні акорди можна вимкнути в програмі
  const items = (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items;
  const off = await page.request.put(`/api/v1/setlists/${setlist.id}/items`, {
    data: {
      items: [{ id: items[0].id, type: 'SONG', songId: song.id, transpose: 2, showChords: false }],
    },
  });
  expect(off.status()).toBe(200);
  await expect(chords).toHaveCount(0);
  await page.request.put(`/api/v1/setlists/${setlist.id}/items`, {
    data: {
      items: [{ id: items[0].id, type: 'SONG', songId: song.id, transpose: 2, showChords: true }],
    },
  });
  await expect(chords).toHaveCount(2);
  await expect(chords.first()).toHaveCSS('color', /rgb\(25[0-5], 2\d\d, \d+\)|oklch/);
  await expect(stage.getByText('Bm', { exact: true })).toBeVisible();
});

test('пульт: показати пункт зараз, поставити наступним, пересунути', async ({ page }) => {
  await registerViaApi(page.request, 'ctl-move');
  const setlist = await createSetlist(page.request, [
    { type: 'TEXT', title: 'Перше', text: 'а' },
    { type: 'TEXT', title: 'Друге', text: 'б' },
    { type: 'TEXT', title: 'Третє', text: 'в' },
  ]);
  const order = async () =>
    (
      (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()).items as Array<{
        title: string;
      }>
    ).map((i) => i.title);
  await page.goto(`/control/${setlist.id}?start=1`);
  const nav = page.getByRole('navigation', { name: 'Сетліст' });
  await expect(page.getByTestId('live-name')).toHaveText('1. Перше');

  // не та послідовність: «Третє» має йти одразу після того, що зараз на екрані
  await nav.getByRole('button', { name: /Третє/ }).click();
  await nav.getByRole('button', { name: 'Наступним' }).click();
  await expect.poll(order).toEqual(['Перше', 'Третє', 'Друге']);
  await expect(page.getByTestId('live-name')).toHaveText('1. Перше');
  await expect(page.getByTestId('next-name')).toHaveText('2. Третє');

  await nav.getByRole('button', { name: 'Пересунути «Третє» нижче' }).click();
  await expect.poll(order).toEqual(['Перше', 'Друге', 'Третє']);
  // показати одразу, оминаючи порядок
  await nav.getByRole('button', { name: 'Зараз' }).click();
  await expect(page.getByTestId('live-name')).toHaveText('3. Третє');
});
