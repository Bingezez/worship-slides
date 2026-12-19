import { expect, test } from '@playwright/test';
import { createSetlist, registerViaApi } from './helpers';

const ID = 'aqz-KE-bpKQ'; // Big Buck Bunny (вільна ліцензія)

test('YouTube без скачування: відео-пункт і музика з посилання', async ({ page, context }) => {
  const account = await registerViaApi(page.request, 'yt-stream');
  const bad = await page.request.get('/api/v1/media/youtube?url=http://127.0.0.1/');
  expect(bad.status()).toBe(400);

  const setlist = await createSetlist(page.request, [
    { type: 'VIDEO', title: 'Ролик', youtube: { id: ID, start: 30 } },
    {
      type: 'TEXT',
      title: 'Слово',
      text: 'Текст',
      audio: { mediaId: '', youtubeId: ID, name: 'Фонова', start: 12 },
    },
    // музика без треку й без YouTube не зберігається
    { type: 'TEXT', title: 'Без музики', text: 'Текст', audio: { mediaId: 'чужий' } },
  ]);
  const saved = (await (await page.request.get(`/api/v1/setlists/${setlist.id}`)).json()) as {
    items: Array<{ youtube: unknown; audio: { youtubeId: string; start: number } | null }>;
  };
  expect(saved.items[0]!.youtube).toEqual({ id: ID, start: 30 });
  expect(saved.items[1]!.audio).toMatchObject({ youtubeId: ID, start: 12 });
  expect(saved.items[2]!.audio).toBeNull();

  // редактор: видно, що це YouTube без скачування
  await page.goto(`/setlists/${setlist.id}`);
  const list = page.getByLabel('Елементи сетліста');
  await list.getByRole('button', { name: /^Ролик/ }).click();
  await expect(list.getByText('YouTube · без скачування').first()).toBeVisible();
  await list.getByRole('button', { name: /^Слово/ }).click();
  await expect(list.getByLabel('Почати з секунди')).toHaveValue('12');
  await expect(
    page.getByRole('button', { name: 'Відео з YouTube (без скачування)' }),
  ).toBeVisible();

  // показ: на екрані програвач YouTube, пульт керує ним як звичайним відео
  await page.goto(`/control/${setlist.id}?start=1`);
  const display = await context.newPage();
  await display.goto(`/display/${account.roomCode}`);
  await expect(display.getByTestId('youtube-player')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Керування відео' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Музика' })).toContainText('Фонова');
});
