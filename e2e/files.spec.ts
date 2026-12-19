import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createSetlist, createSong, registerViaApi, uniqueEmail, waitJob } from './helpers';

// pdf-parse встановлено у worker — беремо його звідти, щоб розглянути сторінки PDF.
const workerRequire = createRequire(path.resolve('apps/worker/package.json'));

async function exportPdf(
  request: Parameters<typeof createSong>[0],
  setlistId: string,
): Promise<Buffer> {
  const { jobId } = (await (
    await request.post(`/api/v1/export/setlist/${setlistId}`, { data: { format: 'pdf' } })
  ).json()) as { jobId: string };
  const job = await waitJob<{ status: string; error: string | null; downloadUrl: string }>(
    request,
    `/api/v1/export/jobs/${jobId}`,
    90_000,
  );
  expect(job.status, job.error ?? '').toBe('done');
  return (await request.get(job.downloadUrl)).body();
}

async function pageAsDataUrl(pdf: Buffer, pageNumber: number): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- типи worker-а недоступні з кореня
  const { PDFParse } = workerRequire('pdf-parse') as typeof import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(pdf) });
  try {
    const shot = await parser.getScreenshot({
      partial: [pageNumber],
      desiredWidth: 192,
      imageDataUrl: true,
      imageBuffer: false,
    });
    return shot.pages[0]!.dataUrl!;
  } finally {
    await parser.destroy();
  }
}

test('PDF: сторінка заповнена повністю, без зсуву і порожніх смуг', async ({ page }) => {
  await registerViaApi(page.request, 'pdf-pixels');
  const themes = (await (await page.request.get('/api/v1/themes')).json()) as Array<{ id: string }>;
  // яскравий фон, щоб відрізнити слайд від чорної порожнечі
  await page.request.patch(`/api/v1/themes/${themes[0]!.id}`, {
    data: { bgColor: '#FF0000', textShadow: true },
  });
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);

  const pdf = await exportPdf(page.request, setlist.id);
  for (const n of [1, 4]) {
    const dataUrl = await pageAsDataUrl(pdf, n);
    const px = await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
      return {
        size: [img.width, img.height],
        top: at(4, 2),
        bottom: at(4, img.height - 3),
        right: at(img.width - 3, 4),
      };
    }, dataUrl);
    expect(px.size[0]! / px.size[1]!, `сторінка ${n} 16:9`).toBeCloseTo(16 / 9, 1);
    for (const [name, rgb] of Object.entries({ top: px.top, bottom: px.bottom, right: px.right })) {
      expect(rgb[0], `сторінка ${n}, ${name}: червоний фон`).toBeGreaterThan(200);
      expect(rgb[1], `сторінка ${n}, ${name}`).toBeLessThan(60);
    }
  }
});

test('імпорт презентації: PDF → сторінки → елемент сетліста → слайди-картинки на екрані', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'presentation');
  const song = await createSong(page.request);
  const source = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }], 'Джерело');
  const pdf = await exportPdf(page.request, source.id);

  // завантаження файлу презентації
  const { uploadUrl, key } = (await (
    await page.request.post('/api/v1/media/upload-url', {
      data: {
        kind: 'presentation',
        fileName: 'slides.pdf',
        mime: 'application/pdf',
        size: pdf.length,
      },
    })
  ).json()) as { uploadUrl: string; key: string };
  expect(
    (
      await page.request.put(uploadUrl, {
        headers: { 'content-type': 'application/octet-stream' },
        data: pdf,
      })
    ).status(),
  ).toBe(200);
  const { jobId } = (await (
    await page.request.post('/api/v1/import/presentation', {
      data: { key, fileName: 'slides.pdf' },
    })
  ).json()) as { jobId: string };
  const job = await waitJob<{
    status: string;
    error: string | null;
    result: { name: string; pages: string[] };
  }>(page.request, `/api/v1/import/jobs/${jobId}`, 90_000);
  expect(job.status, job.error ?? '').toBe('done');
  expect(job.result.name).toBe('slides');
  expect(job.result.pages).toHaveLength(4);
  const pageImage = await page.request.get(job.result.pages[0]!);
  expect(pageImage.headers()['content-type']).toBe('image/png');

  // елемент сетліста з презентацією
  const setlist = await createSetlist(
    page.request,
    [{ type: 'PRESENTATION', presentationJobId: jobId, title: 'Проповідь' }],
    'Служіння',
  );
  await page.goto(`/setlists/${setlist.id}`);
  await expect(page.getByText('Проповідь')).toBeVisible();
  await expect(page.getByText('4 сторінки')).toBeVisible();

  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await page.getByRole('button', { name: /Показати слайд 2/ }).click();
  const pageImage2 = display.locator('img[src*="/presentations/"]').last(); // під час crossfade їх може бути дві
  await expect(pageImage2).toBeVisible();
  const src = await pageImage2.getAttribute('src');
  expect(src).toContain('page-2.png');
});

test('імпорт з файлів: .txt і .pdf', async ({ page }) => {
  await registerViaApi(page.request, 'files');
  const upload = async (name: string, mime: string, data: Buffer) => {
    const { uploadUrl, key } = (await (
      await page.request.post('/api/v1/media/upload-url', {
        data: { kind: 'import', fileName: name, mime, size: data.length },
      })
    ).json()) as { uploadUrl: string; key: string };
    expect(
      (
        await page.request.put(uploadUrl, {
          headers: { 'content-type': 'application/octet-stream' },
          data,
        })
      ).status(),
    ).toBe(200);
    const { jobId } = (await (
      await page.request.post('/api/v1/import/file', { data: { key, fileName: name } })
    ).json()) as { jobId: string };
    return waitJob<{
      status: string;
      error: string | null;
      result: { title: string; sections: Array<{ lines: string[] }> };
    }>(page.request, `/api/v1/import/jobs/${jobId}`);
  };

  const txt = await upload(
    'pisnya.txt',
    'text/plain',
    Buffer.from(
      'Назва з файлу\n\nКуплет 1:\nРядок з текстового файлу\nЩе рядок\n\nПриспів:\nАлілуя з файлу',
      'utf8',
    ),
  );
  expect(txt.status, txt.error ?? '').toBe('done');
  expect(txt.result.title).toBe('Назва з файлу');
  expect(txt.result.sections.map((s) => s.lines[0])).toEqual([
    'Рядок з текстового файлу',
    'Алілуя з файлу',
  ]);

  // PDF із текстом: беремо наш же експорт пісні
  const song = await createSong(page.request, 'Пісня у PDF');
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);
  const pdf = await exportPdf(page.request, setlist.id);
  const fromPdf = await upload('song.pdf', 'application/pdf', pdf);
  expect(fromPdf.status, fromPdf.error ?? '').toBe('done');
  const text = fromPdf.result.sections.flatMap((s) => s.lines).join(' ');
  expect(text).toContain('Рядок один');
  expect(text).toContain('Приспів раз');
});

test('фони і теми: завантаження картинки, вибір фоном, показ на екрані', async ({
  page,
  context,
}) => {
  const account = await registerViaApi(page.request, 'media-ui');
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);

  // синій 64×64 PNG, згенерований у браузері
  const png = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1040ff';
    ctx.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await page.goto('/media');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'blue.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByText('blue.png')).toBeVisible();
  await expect(page.getByText('64×64')).toBeVisible();

  await page.goto('/themes');
  await page.getByRole('button', { name: /Вибрати фото або відео/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /blue\.png/ })
    .click();
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('Тему збережено')).toBeVisible();

  await page.goto(`/control/${setlist.id}`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await page.getByRole('button', { name: /Показати слайд 1/ }).click();
  await expect(display.getByText('Рядок один')).toBeVisible();
  await expect(display.locator('img[src*="/media/"]').last()).toBeVisible();

  // видалення фону: тема лишається, картинка зникає
  await page.goto('/media');
  await page.getByRole('button', { name: /Видалити «blue.png»/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Видалити' }).click();
  await expect(page.locator('figure').filter({ hasText: 'blue.png' })).toHaveCount(0);
  await expect(display.locator('img[src*="/media/"]')).toHaveCount(0);
  await expect(display.getByText('Рядок один')).toBeVisible();
});

test('учасники: додати оператора, змінити роль, видалити', async ({ page }) => {
  await registerViaApi(page.request, 'members-ui');
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Додати', exact: true }).click();
  const email = uniqueEmail('member');
  await page.getByLabel("Ім'я").fill('Марія');
  await page.getByLabel('Електронна пошта').fill(email);
  await page.getByLabel('Пароль').fill('member-pass-1');
  await page.getByRole('dialog').getByRole('button', { name: 'Додати' }).click();
  await expect(page.getByText('Марія')).toBeVisible();
  await page.getByLabel(`Роль: ${email}`).selectOption('EDITOR');
  await expect(page.getByLabel(`Роль: ${email}`)).toHaveValue('EDITOR');
  await page.getByRole('button', { name: `Видалити ${email}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Видалити' }).click();
  await expect(page.getByText('Марія')).toBeHidden();
});

test('відео як елемент служіння: завантаження, додавання, відтворення на екрані', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const account = await registerViaApi(page.request, 'video');
  const song = await createSong(page.request);
  const setlist = await createSetlist(page.request, [{ type: 'SONG', songId: song.id }]);

  // 2-секундний WebM, записаний з canvas у браузері
  await page.goto('/media');
  const webm = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d')!;
    const stream = canvas.captureStream(15);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise<void>((r) => (rec.onstop = () => r()));
    rec.start();
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `hsl(${i * 12}, 80%, 50%)`;
      ctx.fillRect(0, 0, 320, 180);
      await new Promise((r) => setTimeout(r, 66));
    }
    rec.stop();
    await done;
    const buf = await new Blob(chunks, { type: 'video/webm' }).arrayBuffer();
    return btoa(String.fromCharCode(...new Uint8Array(buf)));
  });
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'clip.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from(webm, 'base64'),
    });
  await expect(page.getByText('clip.webm')).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('відео').first()).toBeVisible();

  await page.goto('/setlists/' + setlist.id);
  await page.getByRole('button', { name: /Відео \(MP4, WebM\)/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /clip\.webm/ })
    .click();
  await expect(page.getByLabel('Елементи сетліста').getByText('clip.webm')).toBeVisible();
  await expect(page.getByText('Збережено')).toBeVisible();

  await page.goto('/control/' + setlist.id);
  const display = await context.newPage();
  await display.goto('/display/' + account.roomCode);
  await page.getByRole('navigation', { name: 'Сетліст' }).getByText('clip.webm').click();
  await page.getByRole('button', { name: /Показати слайд 1/ }).click();
  const video = display.locator('video');
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  await page.keyboard.press('ArrowLeft');
  await expect(display.getByText('Приспів два')).toBeVisible();
  await expect(display.locator('video')).toHaveCount(0);
});

test('імпорт PPTX без LibreOffice: слайди стають сторінками-картинками', async ({ page }) => {
  test.setTimeout(300_000);
  await registerViaApi(page.request, 'pptx-import');
  const { readFile } = await import('node:fs/promises');
  const pptx = await readFile(path.resolve('e2e/fixtures/sample.pptx'));
  const { uploadUrl, key } = (await (
    await page.request.post('/api/v1/media/upload-url', {
      data: {
        kind: 'presentation',
        fileName: 'Проповідь.pptx',
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        size: pptx.length,
      },
    })
  ).json()) as { uploadUrl: string; key: string };
  expect(
    (
      await page.request.put(uploadUrl, {
        headers: { 'content-type': 'application/octet-stream' },
        data: pptx,
      })
    ).status(),
  ).toBe(200);
  const { jobId } = (await (
    await page.request.post('/api/v1/import/presentation', {
      data: { key, fileName: 'Проповідь.pptx' },
    })
  ).json()) as { jobId: string };
  const job = await waitJob<{
    status: string;
    error: string | null;
    result: { name: string; pages: string[] };
  }>(page.request, `/api/v1/import/jobs/${jobId}`, 280_000);
  expect(job.status, job.error ?? '').toBe('done');
  expect(job.result.name).toBe('Проповідь');
  expect(job.result.pages).toHaveLength(3);
  const first = await page.request.get(job.result.pages[0]!);
  expect(first.headers()['content-type']).toBe('image/png');
  expect((await first.body()).length).toBeGreaterThan(2000);
});

test('логотип і стартовий слайд: додати, змінити текст, прибрати — зі сторінки служіння', async ({
  page,
}) => {
  await registerViaApi(page.request, 'logo', { startSlide: true });
  const setlist = await createSetlist(page.request, [{ type: 'BLANK' }], 'Недільне служіння');
  const png = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 60;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#f5b83d';
    ctx.fillRect(0, 0, 120, 60);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });

  await page.goto(`/setlists/${setlist.id}`);
  await page.getByRole('button', { name: /Стартовий слайд/ }).click();
  const team = async () =>
    (await (await page.request.get('/api/v1/team')).json()) as {
      logoUrl: string | null;
      startSlide: boolean;
      startSlideText: string | null;
    };

  // логотип: додати
  await page.getByRole('button', { name: 'Додати логотип' }).click();
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByAltText('Логотип')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await team()).logoUrl).toContain('/api/v1/files/media/');

  // текст: змінити і прибрати
  const text = page.getByLabel('Текст стартового слайда');
  await text.fill('Ласкаво просимо!');
  await text.press('Enter');
  await expect.poll(async () => (await team()).startSlideText).toBe('Ласкаво просимо!');
  await page.getByRole('button', { name: 'Прибрати текст' }).click();
  await expect.poll(async () => (await team()).startSlideText).toBeNull();

  // логотип: прибрати
  await page.getByRole('button', { name: 'Прибрати', exact: true }).click();
  await expect(page.getByAltText('Логотип')).toHaveCount(0);
  await expect.poll(async () => (await team()).logoUrl).toBeNull();
  await expect(page.getByRole('button', { name: 'Додати логотип' })).toBeVisible();

  // вимкнути стартовий слайд
  await page.getByRole('switch', { name: 'Починати показ зі стартового слайда' }).click();
  await expect.poll(async () => (await team()).startSlide).toBe(false);
  await expect(page.getByText('вимкнено — показ почнеться з першого елемента')).toBeVisible();
});

test('тема: фон можна прибрати кнопкою', async ({ page }) => {
  await registerViaApi(page.request, 'theme-bg');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.goto('/themes');
  await page.getByRole('button', { name: /Вибрати фото або відео/ }).click();
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({ name: 'bg.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('button', { name: 'Прибрати фон' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Прибрати фон' }).click();
  await expect(page.getByRole('button', { name: 'Прибрати фон' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('Тему збережено')).toBeVisible();
  const themes = (await (await page.request.get('/api/v1/themes')).json()) as Array<{
    bgMediaId: string | null;
  }>;
  expect(themes[0]!.bgMediaId).toBeNull();
});

test('слова з презентації: PPTX → пісня в програмі', async ({ page }) => {
  await registerViaApi(page.request, 'pptx-words');
  const created = await page.request.post('/api/v1/setlists', {
    data: { name: 'Слова', date: new Date().toISOString() },
  });
  const { id } = (await created.json()) as { id: string };
  await page.goto(`/setlists/${id}`);
  await page.getByTestId('lyrics-file').setInputFiles(path.join(__dirname, 'fixtures/sample.pptx'));
  type Item = { type: string; songId: string | null };
  const items = async () =>
    (await (await page.request.get(`/api/v1/setlists/${id}`)).json()).items as Item[];
  await expect.poll(async () => (await items())[0]?.type, { timeout: 60_000 }).toBe('SONG');
  const songId = (await items())[0]!.songId;
  const song = (await (await page.request.get(`/api/v1/songs/${songId}`)).json()) as {
    title: string;
    sections: Array<{ lines: string[] }>;
  };
  console.log(song.title, JSON.stringify(song.sections.map((s) => s.lines)));
  expect(song.sections.flatMap((s) => s.lines).length).toBeGreaterThan(0);
});
