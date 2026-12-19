import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = process.env.API_URL ?? 'http://localhost:3001';

export const SONG_TEXT = `Пісня для тесту

Куплет 1:
Am   F   C   G
Перший рядок першого куплета
Другий рядок першого куплета

Приспів:
Алілуя, алілуя
Слава Тобі навіки

Куплет 2:
Перший рядок другого куплета
Другий рядок другого куплета

Приспів`;

export function uniqueEmail(prefix = 'e2e'): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

export type Account = { email: string; password: string; roomCode: string; teamId: string };

/** Реєструє нову команду через API; cookie сесії лишається в request-контексті. */
export async function registerViaApi(
  request: APIRequestContext,
  prefix = 'e2e',
  options: { startSlide?: boolean } = {},
): Promise<Account> {
  const email = uniqueEmail(prefix);
  const password = 'test-password-1';
  const res = await request.post('/api/v1/auth/register', {
    data: { email, password, name: 'Тест', teamName: `Команда ${prefix}` },
  });
  expect(res.status(), await res.text()).toBe(201);
  const me = (await res.json()) as { team: { id: string; roomCode: string } };
  // Більшість сценаріїв перевіряє слайди пісень напряму, тому стартовий слайд за замовчуванням
  // вимкнено; його поведінку перевіряє окремий тест.
  if (!options.startSlide) {
    const patched = await request.patch('/api/v1/team', { data: { startSlide: false } });
    expect(patched.status()).toBe(200);
  }
  return { email, password, roomCode: me.team.roomCode, teamId: me.team.id };
}

export async function createSong(
  request: APIRequestContext,
  title = 'Тестова пісня',
): Promise<{ id: string }> {
  const res = await request.post('/api/v1/songs', {
    data: {
      title,
      sections: [
        { code: 'V1', type: 'VERSE', label: 'Куплет 1', lines: ['Рядок один', 'Рядок два'] },
        { code: 'C', type: 'CHORUS', label: 'Приспів', lines: ['Приспів раз', 'Приспів два'] },
        { code: 'V2', type: 'VERSE', label: 'Куплет 2', lines: ['Рядок три', 'Рядок чотири'] },
      ],
      order: ['V1', 'C', 'V2', 'C'],
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { id: string };
}

export async function createSetlist(
  request: APIRequestContext,
  items: unknown[],
  name = 'Тестове служіння',
): Promise<{ id: string; items: Array<{ id: string }> }> {
  const created = await request.post('/api/v1/setlists', {
    data: { name, date: new Date().toISOString() },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const saved = await request.put(`/api/v1/setlists/${id}/items`, { data: { items } });
  expect(saved.status(), await saved.text()).toBe(200);
  return (await saved.json()) as { id: string; items: Array<{ id: string }> };
}

/** Чекає завершення завдання імпорту або експорту. */
export async function waitJob<T extends { status: string; error?: string | null }>(
  request: APIRequestContext,
  path: string,
  timeoutMs = 60_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = (await (await request.get(path)).json()) as T;
    if (job.status === 'done' || job.status === 'failed') return job;
    if (Date.now() > deadline) throw new Error(`Завдання ${path} не завершилося: ${job.status}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Текст, який зараз видно на екрані проектора. */
export function displayText(display: Page) {
  return display.locator('body');
}
