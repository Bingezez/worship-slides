import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type WebSocketRoute,
} from '@playwright/test';
import { API, createSetlist, createSong, registerViaApi, SONG_TEXT, uniqueEmail } from './helpers';

/** Критерій етапу 1: «вставив текст → через 30 с показуєш на другому вікні». */
test('імпорт тексту → сетліст → показ на екрані', async ({ page, context }) => {
  const started = Date.now();

  // 1. Реєстрація команди
  await page.goto('/register');
  await page.getByLabel("Ваше ім'я").fill('Оператор');
  await page.getByLabel('Церква або команда').fill('Тестова церква');
  await page.getByLabel('Електронна пошта').fill(uniqueEmail('ui'));
  await page.getByLabel('Пароль').fill('test-password-1');
  await page.getByRole('button', { name: 'Створити команду' }).click();
  await expect(page).toHaveURL(/\/setlists$/);

  // 2. Імпорт вставленим текстом
  await page.goto('/songs/import');
  await page.getByRole('tab', { name: 'Вставити текст' }).click();
  await page.getByLabel('Текст пісні').fill(SONG_TEXT);
  await page.getByRole('button', { name: 'Імпортувати' }).click();

  // 3. Рев'ю: назва, секції, порядок, прев'ю слайдів
  await expect(page.getByRole('heading', { name: 'Перевірте пісню' })).toBeVisible();
  await expect(page.getByLabel('Назва', { exact: true })).toHaveValue('Пісня для тесту');
  await expect(page.getByLabel('Текст секції V1')).toHaveValue(/Перший рядок першого куплета/);
  await expect(page.getByLabel('Текст секції V1')).not.toHaveValue(/Am/);
  await expect(page.getByLabel('Текст секції C', { exact: true })).toHaveValue(/Алілуя/);
  await expect(
    page.getByRole('complementary', { name: "Прев'ю слайдів" }).locator('figure'),
  ).toHaveCount(4);
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page).toHaveURL(/\/songs$/);
  await expect(page.getByRole('link', { name: 'Пісня для тесту', exact: true })).toBeVisible();

  // 4. Сетліст
  await page.goto('/setlists');
  await page.getByRole('button', { name: 'Нове служіння' }).first().click();
  await page.getByRole('button', { name: 'Створити', exact: true }).click();
  await expect(page).toHaveURL(/\/setlists\/[a-z0-9]+$/);
  await page.getByRole('button', { name: /Пісня для тесту/ }).click();
  await expect(page.getByLabel('Елементи сетліста').getByText('Пісня для тесту')).toBeVisible();
  await expect(page.getByText('Збережено')).toBeVisible();

  // 5. Пульт
  await page.getByRole('button', { name: 'Почати показ' }).click();
  await expect(page).toHaveURL(/\/control\//);
  const slides = page
    .getByRole('main', { name: 'Слайди' })
    .getByRole('button', { name: /Показати слайд/ });
  // показ починається зі стартового слайда
  await expect(
    page.getByRole('navigation', { name: 'Сетліст' }).getByText('Стартовий слайд'),
  ).toBeVisible();
  await expect(slides).toHaveCount(1);

  // 6. Екран у другому вікні
  const roomCode = await page.evaluate(async () => {
    const me = (await (await fetch('/api/v1/auth/me')).json()) as { team: { roomCode: string } };
    return me.team.roomCode;
  });
  const display = await context.newPage();
  await display.goto(`/display/${roomCode}`);
  await expect(page.getByText('Екран підключено')).toBeVisible();
  await expect(display.getByText('Недільне служіння')).toBeVisible();
  await expect(display.getByText('Тестова церква')).toBeVisible();

  // далі — перший слайд пісні; клік = показати
  await page.keyboard.press('ArrowRight');
  await expect(slides).toHaveCount(4);
  await slides.nth(0).click();
  await expect(display.getByText('Перший рядок першого куплета')).toBeVisible();
  expect(Date.now() - started, 'від реєстрації до слайда на екрані').toBeLessThan(30_000);

  // 7. Гарячі клавіші
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Алілуя, алілуя')).toBeVisible();
  await expect(display.getByText('Перший рядок першого куплета')).toBeHidden();

  await page.keyboard.press('Space');
  await expect(display.getByText('Перший рядок другого куплета')).toBeVisible();

  await page.keyboard.press('ArrowLeft');
  await expect(display.getByText('Алілуя, алілуя')).toBeVisible();

  await page.keyboard.press('KeyB'); // чорний екран
  await expect(display.getByText('Алілуя, алілуя')).toBeHidden();
  await expect(page.getByRole('button', { name: /Чорний/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(display.getByText('Алілуя, алілуя')).toBeVisible();

  await page.keyboard.press('KeyX'); // без тексту
  await expect(display.getByText('Алілуя, алілуя')).toBeHidden();
  await page.keyboard.press('KeyX');
  await expect(display.getByText('Алілуя, алілуя')).toBeVisible();

  await page.keyboard.press('Digit2'); // куплет 2
  await expect(display.getByText('Перший рядок другого куплета')).toBeVisible();
  await page.keyboard.press('Digit1'); // куплет 1
  await expect(display.getByText('Перший рядок першого куплета')).toBeVisible();
  await page.keyboard.press('KeyC'); // приспів
  await expect(display.getByText('Алілуя, алілуя')).toBeVisible();

  // 8. Екран перезавантажився — отримує повний стан (state:full)
  await display.reload();
  await expect(display.getByText('Алілуя, алілуя')).toBeVisible();
});

async function openControlAndDisplay(page: Page) {
  const account = await registerViaApi(page.request, 'live');
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [
    { type: 'SONG', songId: song.id },
    { type: 'TEXT', title: 'Оголошення', text: 'Зустріч у середу' },
  ]);
  await page.goto(`/control/${setlist.id}`);
  const display = await page.context().newPage();
  await display.goto(`/display/${account.roomCode}`);
  await expect(page.getByText('Екран підключено')).toBeVisible();
  await page.getByRole('button', { name: /Показати слайд 1/ }).click();
  await expect(display.getByText('Рядок один')).toBeVisible();
  return { account, song, setlist, display };
}

test('пульт з телефона за QR-токеном керує екраном без входу', async ({ page, browser }) => {
  const { account, display } = await openControlAndDisplay(page);

  await page.getByRole('button', { name: 'QR' }).click();
  await expect(page.getByAltText('QR-код пульта')).toBeVisible();
  const link = await page.locator('p.font-mono').innerText();
  expect(link).toContain(`/remote/${account.roomCode}?t=`);
  const token = new URL(link).searchParams.get('t')!;
  await page.keyboard.press('Escape'); // закрити діалог QR

  // телефон: окремий контекст без cookie
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const remote = await phone.newPage();
  await remote.goto(`/remote/${account.roomCode}?t=${encodeURIComponent(token)}`);
  await expect(remote.getByText('Слайд 1 з 4')).toBeVisible();

  await remote.getByRole('button', { name: /Далі/ }).click();
  await expect(display.getByText('Приспів раз')).toBeVisible();
  await expect(remote.getByText('Слайд 2 з 4')).toBeVisible();

  await remote.getByRole('button', { name: 'Чорний' }).click();
  await expect(display.getByText('Приспів раз')).toBeHidden();
  await expect(page.getByRole('button', { name: /Чорний/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // без токена пульт не пускає
  const stranger = await phone.newPage();
  await stranger.goto(`/remote/${account.roomCode}`);
  await expect(stranger.getByText(/QR-код недійсний/)).toBeVisible();
  await phone.close();
});

test('телефон: програма списком — вибрати пісню і слайд, поставити наступною', async ({
  page,
  browser,
}) => {
  const account = await registerViaApi(page.request, 'phone');
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [
    { type: 'SONG', songId: song.id },
    { type: 'TEXT', title: 'Оголошення', text: 'Зустріч у середу' },
    { type: 'TEXT', title: 'Молитва', text: 'Молимось разом' },
  ]);
  await page.goto(`/control/${setlist.id}`);
  const display = await page.context().newPage();
  await display.goto(`/display/${account.roomCode}`);
  await expect(page.getByText('Екран підключено')).toBeVisible();
  await page.getByRole('button', { name: /Показати слайд 1/ }).click();
  await expect(display.getByText('Рядок один')).toBeVisible();
  const { token } = (await (await page.request.post(`${API}/api/v1/live/remote-token`)).json()) as {
    token: string;
  };

  // телефон без входу: програму видно одразу, без додаткових кнопок
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const remote = await phone.newPage();
  await remote.goto(`/remote/${account.roomCode}?t=${encodeURIComponent(token)}`);
  const list = remote.getByRole('navigation', { name: 'Програма' });
  const rows = list.locator('[data-live] > button');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('На екрані');
  await expect(rows.nth(1)).toContainText('Оголошення');
  await expect(rows.nth(1)).toContainText('наступна');

  // тап на пункт лише розгортає його — екран не перемикається
  await rows.nth(2).click();
  await expect(rows.nth(2)).toHaveAttribute('aria-expanded', 'true');
  await expect(display.getByText('Рядок один')).toBeVisible();

  // «Наступним»: Молитва стає одразу після пісні — і на пульті за комп'ютером теж
  const actions = list.getByRole('group', { name: 'Дії: Молитва' });
  await actions.getByRole('button', { name: 'Наступним' }).click();
  await expect(rows.nth(1)).toContainText('Молитва');
  await expect(rows.nth(1)).toContainText('наступна');
  await expect(rows.nth(2)).toContainText('Оголошення');
  await expect(display.getByText('Рядок один')).toBeVisible();
  await remote.screenshot({ path: '.data/test-results/phone-remote.png' });

  // «На екран» показує вибраний пункт
  await actions.getByRole('button', { name: 'На екран' }).click();
  await expect(display.getByText('Молимось разом')).toBeVisible();
  await expect(rows.nth(1)).toContainText('На екрані');

  // слайд усередині пісні: розгорнути пісню і тицьнути на потрібний
  await rows.nth(0).click();
  await list.getByRole('button', { name: /^Слайд 2:/ }).click();
  await expect(display.getByText('Приспів раз')).toBeVisible();
  await expect(remote.getByText('Слайд 2 з 4')).toBeVisible();
  await remote.screenshot({ path: '.data/test-results/phone-remote-song.png' });

  // кнопка в шапці ховає список і показує великий слайд
  await remote.getByRole('button', { name: 'Список пісень' }).click();
  await expect(list).toBeHidden();
  await phone.close();
});

/** Керований «обрив» зв'язку із сервером для всіх сокетів контексту. */
async function controllableServer(context: BrowserContext) {
  let blocked = false;
  const open = new Set<WebSocketRoute>();
  await context.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (blocked) {
      void ws.close();
      return;
    }
    const server = ws.connectToServer();
    open.add(ws);
    ws.onMessage((message) => {
      if (!blocked) server.send(message);
    });
    server.onMessage((message) => {
      if (!blocked) ws.send(message);
    });
    ws.onClose(() => open.delete(ws));
  });
  await context.route(/\/socket\.io\//, (route) => (blocked ? route.abort() : route.continue()));
  const closeAll = () => {
    for (const ws of [...open]) void ws.close();
    open.clear();
  };
  return {
    /** Пакети мовчки губляться, сокет ще вважає себе підключеним (найгірший випадок). */
    silentDeath: () => void (blocked = true),
    /** З'єднання розірвано явно. */
    drop: () => {
      blocked = true;
      closeAll();
    },
    restore: () => {
      blocked = false;
      closeAll(); // змушуємо сокети перепідключитися
    },
  };
}

async function expectOnFreshDisplay(page: Page, displayUrl: string, text: string) {
  // Новий екран в іншому браузері бачить лише те, що знає сервер.
  const other = await page.context().browser()!.newContext();
  const second = await other.newPage();
  await second.goto(displayUrl);
  await expect(second.getByText(text)).toBeVisible();
  await other.close();
}

test('зв’язок «тихо» обірвався: екран на тому ж комп’ютері слухається пульта, сервер наздоганяє', async ({
  page,
}) => {
  const server = await controllableServer(page.context());
  const { display } = await openControlAndDisplay(page);

  server.silentDeath();
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Приспів раз')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Рядок три')).toBeVisible();

  // зв'язок повернувся: пульт синхронізує сервер, екран не відкочується на старий слайд
  server.restore();
  await expectOnFreshDisplay(page, display.url(), 'Рядок три');
  await page.waitForTimeout(2500);
  await expect(display.getByText('Рядок три')).toBeVisible();
  await expect(page.getByRole('button', { name: /Показати слайд 3/ })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

test('сервер недоступний: пульт показує попередження і керує екраном через BroadcastChannel', async ({
  page,
}) => {
  const server = await controllableServer(page.context());
  const { display } = await openControlAndDisplay(page);
  const offline = page.getByRole('status').filter({ hasText: /Немає зв’язку|Офлайн/ });

  server.drop();
  await expect(offline).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Приспів раз')).toBeVisible();
  await page.keyboard.press('KeyB');
  await expect(display.getByText('Приспів раз')).toBeHidden();
  await page.keyboard.press('KeyB');
  await expect(display.getByText('Приспів раз')).toBeVisible();

  // екран перезавантажили без сервера: стан і дека відновлюються з кешу та від пульта
  await display.reload();
  await expect(display.getByText('Приспів раз')).toBeVisible();

  server.restore();
  await expect(offline).toBeHidden({ timeout: 20_000 });
  await expectOnFreshDisplay(page, display.url(), 'Приспів раз');
});

test('зміна пісні в редакторі одразу оновлює деку в кімнаті', async ({ page }) => {
  const { song, display } = await openControlAndDisplay(page);
  const res = await page.request.patch(`/api/v1/songs/${song.id}`, {
    data: {
      sections: [
        { code: 'V1', type: 'VERSE', label: 'Куплет 1', lines: ['Оновлений рядок', 'Рядок два'] },
        { code: 'C', type: 'CHORUS', label: 'Приспів', lines: ['Приспів раз', 'Приспів два'] },
      ],
      order: ['V1', 'C'],
    },
  });
  expect(res.status()).toBe(200);
  await expect(display.getByText('Оновлений рядок')).toBeVisible();
  await expect(
    page.getByRole('main', { name: 'Слайди' }).getByRole('button', { name: /Показати слайд/ }),
  ).toHaveCount(2);
});

test('експорт PDF: сторінок стільки ж, скільки слайдів', async ({ page }) => {
  const account = await registerViaApi(page.request, 'pdf');
  expect(account.roomCode).toHaveLength(6);
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);

  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: 'Експорт' }).click();
  const download = page.waitForEvent('download', { timeout: 80_000 });
  await page.getByRole('menuitem', { name: /PDF/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Тестове служіння.pdf');

  const path = await file.path();
  const { readFile } = await import('node:fs/promises');
  const pdf = await readFile(path);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  expect(pages).toBe(4);
});

test('оператор бачить пульт, але не кнопки редагування', async ({ page, browser }) => {
  await registerViaApi(page.request, 'ui-roles');
  const email = uniqueEmail('ui-operator');
  await page.request.post('/api/v1/team/members', {
    data: { email, name: 'Оператор', role: 'OPERATOR', password: 'operator-pass-1' },
  });
  const song = await createSong(page.request, 'Пісня команди');
  await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);

  const ctx = await browser.newContext();
  const operator = await ctx.newPage();
  await operator.goto('/songs');
  await expect(operator).toHaveURL(/\/login\?next=%2Fsongs$/);
  await operator.getByLabel('Електронна пошта').fill(email);
  await operator.getByLabel('Пароль').fill('operator-pass-1');
  await operator.getByRole('button', { name: 'Увійти' }).click();
  await expect(operator).toHaveURL(/\/songs$/);
  await expect(operator.getByRole('link', { name: 'Пісня команди' })).toBeVisible();
  await expect(operator.getByRole('button', { name: 'Додати пісню' })).toHaveCount(0);

  await operator.goto('/setlists');
  await expect(operator.getByRole('button', { name: 'Нове служіння' })).toHaveCount(0);
  await operator.getByRole('button', { name: 'Показ' }).click();
  await expect(operator).toHaveURL(/\/control\//);
  await expect(operator.getByRole('button', { name: /Показати слайд 1/ })).toBeVisible();
  await ctx.close();
});

test('стартовий слайд: показ завжди починається з нього, перезавантаження пульта позицію не збиває', async ({
  page,
  context,
}) => {
  await registerViaApi(page.request, 'start', { startSlide: true });
  const song = await createSong(page.request);
  const setlist = await createSetlist(
    page.request,
    [{ type: 'SONG', songId: song.id }],
    'Недільне служіння',
  );
  const nav = page.getByRole('navigation', { name: 'Сетліст' });

  // «Почати показ» одразу відкриває вікно екрана зі стартовим слайдом
  await page.goto(`/setlists/${setlist.id}`);
  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Почати показ' }).click();
  const display = await popup;
  await expect(display).toHaveURL(/\/display\//);
  await expect(display.getByText('Недільне служіння')).toBeVisible();
  await expect(display.getByText('Команда start')).toBeVisible();
  await expect(page).toHaveURL(/\/control\/[a-z0-9]+$/); // ?start=1 прибрано з адреси
  await expect(nav.getByText('Стартовий слайд')).toBeVisible();

  // клікер веде далі до пісні
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Рядок один')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(display.getByText('Приспів раз')).toBeVisible();

  // перезавантаження пульта посеред служіння не повертає екран на початок
  await page.reload();
  await expect(nav.getByText('Стартовий слайд')).toBeVisible();
  await display.waitForTimeout(800);
  await expect(display.getByText('Приспів раз')).toBeVisible();

  // а нове «Почати показ» — повертає
  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: 'Почати показ' }).click();
  await expect(display.getByText('Недільне служіння')).toBeVisible();
  await expect(display.getByText('Приспів раз')).toBeHidden();

  // власний текст із налаштувань: назва служіння стає підзаголовком
  expect(
    (
      await page.request.patch('/api/v1/team', { data: { startSlideText: 'Ласкаво просимо!' } })
    ).status(),
  ).toBe(200);
  await expect(display.getByText('Ласкаво просимо!')).toBeVisible();
  await expect(display.getByText('Недільне служіння').last()).toBeVisible(); // під час crossfade шарів два

  // вимкнули — стартового слайда немає, показ іде з першої пісні
  expect((await page.request.patch('/api/v1/team', { data: { startSlide: false } })).status()).toBe(
    200,
  );
  await expect(nav.getByText('Стартовий слайд')).toHaveCount(0);
  await expect(display.getByText('Рядок один')).toBeVisible();
});

/** Дозвіл «керувати вікнами на всіх екранах» для контексту тесту (через CDP, як «Дозволити»). */
async function grantWindowManagement(browser: Browser, origin: string) {
  const session = await browser.newBrowserCDPSession();
  const { browserContextIds } = (await session.send('Target.getBrowserContexts')) as {
    browserContextIds: string[];
  };
  for (const browserContextId of browserContextIds) {
    await session.send('Browser.grantPermissions', {
      permissions: ['windowManagement'],
      origin,
      browserContextId,
    });
  }
  // Сесію не від'єднуємо: Chromium скидає DevTools-дозволи разом із нею.
}

test('як у PowerPoint: екран відкривається одразу на весь екран без кліків, клікер працює з вікна екрана', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  await grantWindowManagement(browser, baseURL!);
  await registerViaApi(page.request, 'fullscreen', { startSlide: true });
  const song = await createSong(page.request);
  const setlist = await createSetlist(
    page.request,
    [{ type: 'SONG', songId: song.id }],
    'Недільне служіння',
  );
  await page.goto(`/setlists/${setlist.id}`);
  // дозвіл є — банер «Дозволити» не показується
  await expect(page.getByRole('note')).toHaveCount(0);
  await page.waitForTimeout(500); // прогрів маршруту екрана

  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Почати показ' }).click();
  const display = await popup;
  await expect(display).toHaveURL(/\/display\/[A-Z0-9]+\?fs=1$/);

  // без жодного кліку у вікні екрана
  const isFullscreen = () => display.evaluate(() => document.fullscreenElement !== null);
  await expect.poll(isFullscreen, { timeout: 5000 }).toBe(true);
  await expect(display.getByRole('button', { name: /розгорнеться на весь екран/ })).toHaveCount(0);
  await expect(display.getByText('Недільне служіння')).toBeVisible();

  // фокус у вікні екрана: клавіші клікера йдуть на пульт через BroadcastChannel
  await display.keyboard.press('ArrowRight');
  await expect(display.getByText('Рядок один')).toBeVisible();
  await expect(
    page.getByRole('main', { name: 'Слайди' }).getByRole('button', { name: /Показати слайд 1/ }),
  ).toHaveAttribute('aria-current', 'true');
  await display.keyboard.press('ArrowLeft');
  await expect(display.getByText('Недільне служіння')).toBeVisible();
});

test('перший запуск із двома екранами без дозволу: екран не закриває пульт, просить один клік і пропонує дозвіл', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'fs-first-run', { startSlide: true });
  const setlist = await createSetlist(page.request, [{ type: 'BLANK' }]);

  // банер одноразового дозволу біля «Почати показ»
  await page.goto(`/setlists/${setlist.id}`);
  await expect(page.getByRole('note').getByRole('button', { name: 'Дозволити' })).toBeVisible();

  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  // два монітори, дозволу бачити їх ще немає — вікно відкрилось би на екрані пульта
  await display.addInitScript(() => {
    Object.defineProperty(screen, 'isExtended', { get: () => true });
  });
  await display.goto(`/display/${account.roomCode}?fs=1`);

  const isFullscreen = () => display.evaluate(() => document.fullscreenElement !== null);
  const prompt = display.getByRole('button', { name: /розгорнеться на весь екран/ });
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('натисніть «Дозволити» у запиті на пульті');
  expect(await isFullscreen()).toBe(false);
  await prompt.click();
  await expect.poll(isFullscreen).toBe(true);
  await expect(prompt).toHaveCount(0);
  await expect(display.getByText('Тестове служіння')).toBeVisible();

  // Налаштування: картка «Проектор» з кнопкою одноразового дозволу
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Проектор' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Дозволити' })).toBeVisible();
});
