// Аудіофайл на диску → запис у медіатеці команди (тривалість і хвиля — через ffmpeg, якщо він є).
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { open, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { contentTypeFor } from '@ws/storage';
import type { Ctx } from '../context';
import { UserError } from '../errors';
import { SAFE_ENV } from '../safe-env';

const run = promisify(execFile);
export const MAX_AUDIO_BYTES = 200 * 1024 * 1024;
export const AUDIO_EXT = new Set(['.mp3', '.m4a', '.wav', '.ogg']);
const PEAKS = 400;
const RATE = 1000;

/** Рівні гучності (0..1) з 16-бітного моно PCM. */
export function pcmPeaks(pcm: Buffer, count = PEAKS): number[] {
  const samples = Math.floor(pcm.length / 2);
  const size = Math.max(1, Math.floor(samples / count));
  const peaks: number[] = [];
  for (let i = 0; i < count && i * size < samples; i++) {
    let max = 0;
    for (let j = i * size; j < Math.min(samples, (i + 1) * size); j++)
      max = Math.max(max, Math.abs(pcm.readInt16LE(j * 2)));
    peaks.push(max);
  }
  const top = Math.max(1, ...peaks);
  return peaks.map((p) => Math.round((p / top) * 100) / 100);
}

/** Перші байти файлу мають відповідати його розширенню (а не бути, скажімо, плейлистом). */
export function isAudioHead(head: Buffer, ext: string): boolean {
  const ascii = (a: number, b: number) => head.subarray(a, b).toString('latin1');
  switch (ext) {
    case '.mp3':
      return ascii(0, 3) === 'ID3' || (head[0] === 0xff && (head[1]! & 0xe0) === 0xe0);
    case '.m4a':
      return ascii(4, 8) === 'ftyp';
    case '.wav':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE';
    case '.ogg':
      return ascii(0, 4) === 'OggS';
    default:
      return false;
  }
}

async function looksLikeAudio(file: string, ext: string): Promise<boolean> {
  const handle = await open(file, 'r');
  try {
    const head = Buffer.alloc(12);
    await handle.read(head, 0, 12, 0);
    return isAudioHead(head, ext);
  } finally {
    await handle.close();
  }
}

async function analyse(file: string): Promise<{ duration: number | null; peaks: number[] | null }> {
  try {
    const { stdout } = await run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-i',
        file,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(RATE),
        '-f',
        's16le',
        '-',
      ],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 180_000, env: SAFE_ENV },
    );
    const duration = stdout.length / 2 / RATE;
    return duration > 0 ? { duration, peaks: pcmPeaks(stdout) } : { duration: null, peaks: null };
  } catch {
    return { duration: null, peaks: null };
  }
}

export async function saveAudio(
  ctx: Ctx,
  teamId: string,
  file: string,
  name: string,
): Promise<{ id: string; name: string }> {
  const ext = path.extname(file).toLowerCase();
  if (!AUDIO_EXT.has(ext)) throw new UserError('Підтримуються лише MP3, M4A, WAV та OGG');
  const { size } = await stat(file);
  if (size > MAX_AUDIO_BYTES) throw new UserError('Файл завеликий: дозволено до 200 МБ');
  if (!(await looksLikeAudio(file, ext)))
    throw new UserError('Це не схоже на аудіофайл. Надішліть MP3, M4A, WAV або OGG.');
  const info = await analyse(file);
  const key = `media/${teamId}/${randomBytes(12).toString('hex')}${ext}`;
  await ctx.storage.put(key, await readFile(file), { contentType: contentTypeFor(key) });
  const media = await ctx.prisma.media.create({
    data: {
      teamId,
      type: 'AUDIO',
      name: name.trim().slice(0, 200) || 'Аудіо',
      key,
      mime: contentTypeFor(key),
      size,
      duration: info.duration,
      peaks: info.peaks ?? undefined,
    },
  });
  return { id: media.id, name: media.name };
}
