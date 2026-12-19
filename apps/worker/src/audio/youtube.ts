// Аудіо з YouTube через yt-dlp, встановлений на комп'ютері (сам застосунок його не скачує).
import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { youtubeId } from '@ws/shared';
import { UserError } from '../errors';
import { SAFE_ENV } from '../safe-env';

const run = promisify(execFile);
const MAX_SECONDS = 3 * 3600;

/** Аргументи без оболонки: адреса збирається лише з перевіреного id відео. */
export function ytDlpArgs(id: string, dir: string): string[] {
  return ytDlpArgsFor(`https://www.youtube.com/watch?v=${id}`, dir, MAX_SECONDS);
}

function ytDlpArgsFor(target: string, dir: string, maxSeconds: number): string[] {
  return [
    '--ignore-config',
    '--no-playlist',
    '--no-progress',
    '--no-warnings',
    '--js-runtimes',
    'node',
    '--match-filters',
    `!is_live & duration<=${maxSeconds}`,
    '--max-filesize',
    '200M',
    '-f',
    'bestaudio[ext=m4a]/bestaudio',
    '-x',
    '--audio-format',
    'm4a',
    '--no-simulate',
    '--print',
    '%(title)s',
    '-o',
    path.join(dir, 'audio.%(ext)s'),
    '--',
    target,
  ];
}

/** Пошук пісні на YouTube за назвою (для посилань Spotify): перший результат до 20 хв. */
export function searchQuery(name: string): string {
  // лише літери, цифри й прості знаки — запит не може стати параметром програми
  const clean = name
    .replace(/[^\p{L}\p{N}\s'’.,&()-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
  if (!clean) throw new UserError('Не вдалося скласти пошуковий запит');
  return `ytsearch1:${clean} audio`;
}

export function searchYoutube(
  command: string,
  name: string,
  dir: string,
): Promise<{ file: string; title: string }> {
  return runYtDlp(command, ytDlpArgsFor(searchQuery(name), dir, 1200), dir);
}

export async function downloadYoutube(
  command: string,
  url: string,
  dir: string,
): Promise<{ file: string; title: string }> {
  const id = youtubeId(url);
  if (!id) throw new UserError('Це не посилання на відео YouTube');
  return runYtDlp(command, ytDlpArgs(id, dir), dir);
}

async function runYtDlp(
  command: string,
  args: string[],
  dir: string,
): Promise<{ file: string; title: string }> {
  let title = '';
  try {
    const { stdout } = await run(command, args, { timeout: 600_000, env: SAFE_ENV });
    title = stdout.split('\n')[0]?.trim() ?? '';
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if (e.code === 'ENOENT')
      throw new UserError(
        'Щоб брати аудіо з YouTube, встановіть yt-dlp і ffmpeg: у Терміналі «brew install yt-dlp ffmpeg». Потім спробуйте ще раз.',
      );
    if (/private|unavailable|not available|removed/i.test(e.stderr ?? ''))
      throw new UserError('Це відео недоступне');
    throw new UserError('YouTube не віддав аудіо. Оновіть yt-dlp або спробуйте пізніше.');
  }
  const found = (await readdir(dir)).find((f) => f === 'audio.m4a');
  if (!found)
    throw new UserError('Відео задовге (понад 3 години), завелике або це пряма трансляція');
  return { file: path.join(dir, found), title };
}
