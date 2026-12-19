// Будь-яке відео → фон: без звуку, Full HD, з плавним стиком кінця й початку, за бажанням темніше.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { UserError } from '../errors';
import { SAFE_ENV } from '../safe-env';

const run = promisify(execFile);
const FADE = 1.5;
const MAX_SECONDS = 30;

export function loopFilter(duration: number, dark: boolean): string {
  const total = Math.min(MAX_SECONDS, duration - 0.1);
  const look = [
    'fps=30',
    'scale=1920:1080:force_original_aspect_ratio=increase',
    'crop=1920:1080',
    'setsar=1',
    ...(dark
      ? ['eq=brightness=-0.12:saturation=0.9', 'colorlevels=romax=0.6:gomax=0.6:bomax=0.6']
      : []),
    'format=yuv420p',
  ].join(',');
  const head = `[0:v]trim=0:${total.toFixed(2)},setpts=PTS-STARTPTS,${look}`;
  // Надто коротке для переходу — лишаємо як є.
  if (total < FADE * 2 + 0.5) return `${head}[out]`;
  return (
    `${head},split[a][b];` +
    `[a]trim=${FADE}:${total.toFixed(2)},setpts=PTS-STARTPTS[m];` +
    `[b]trim=0:${FADE},setpts=PTS-STARTPTS[h];` +
    `[m][h]xfade=transition=fade:duration=${FADE}:offset=${(total - FADE * 2).toFixed(2)}[out]`
  );
}

export async function makeLoop(
  source: string,
  output: string,
  thumb: string,
  dark: boolean,
): Promise<void> {
  try {
    // Лише локальний файл у відомому контейнері: жодних мережевих протоколів і списків файлів.
    const guard = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska'];
    const { stdout } = await run(
      'ffprobe',
      ['-v', 'error', ...guard, '-show_entries', 'format=duration', '-of', 'csv=p=0', source],
      { timeout: 30_000, env: SAFE_ENV },
    );
    const duration = Number(stdout.trim());
    if (!(duration > 0.5)) throw new UserError('Не вдалося прочитати відео');
    await run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        ...guard,
        '-i',
        source,
        '-an',
        '-filter_complex',
        loopFilter(duration, dark),
        '-map',
        '[out]',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '22',
        '-maxrate',
        '8M',
        '-bufsize',
        '16M',
        '-movflags',
        '+faststart',
        output,
      ],
      { timeout: 600_000, env: SAFE_ENV },
    );
    await run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-ss',
        '0.3',
        '-i',
        output,
        '-frames:v',
        '1',
        '-vf',
        'scale=960:-2',
        '-q:v',
        '3',
        thumb,
      ],
      { timeout: 60_000, env: SAFE_ENV },
    );
  } catch (err) {
    if (err instanceof UserError) throw err;
    if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      throw new UserError('Для фонових відео встановіть ffmpeg: «brew install ffmpeg».');
    throw new UserError('Не вдалося обробити відео. Спробуйте інший файл MP4 або WebM.');
  }
}
