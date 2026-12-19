import { MediaZ, UploadUrlResponseZ, type Media, type UploadKind } from '@ws/shared';
import { api, ApiError } from './api';
import { apiOrigin } from './config';

/** Завантажує файл за підписаним посиланням і повертає ключ у сховищі. */
export async function uploadFile(
  file: Blob,
  kind: UploadKind,
  fileName: string,
  mime: string,
): Promise<string> {
  const { uploadUrl, key } = await api.post(
    '/media/upload-url',
    { kind, fileName, mime, size: file.size },
    UploadUrlResponseZ,
  );
  const res = await fetch(`${apiOrigin()}${uploadUrl}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream' },
    body: file,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(data?.message || 'Не вдалося завантажити файл', res.status);
  }
  return key;
}

type Preview = { blob: Blob; width: number; height: number };

const THUMB_WIDTH = 960;

function drawToJpeg(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const scale = Math.min(1, THUMB_WIDTH / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('thumb'))),
      'image/jpeg',
      0.82,
    ),
  );
}

async function imagePreview(file: File): Promise<Preview> {
  const bitmap = await createImageBitmap(file);
  try {
    return {
      blob: await drawToJpeg(bitmap, bitmap.width, bitmap.height),
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

/** Кадр-постер відео (використовується як мініатюра і як фон у PPTX/PDF). */
function videoPreview(file: File): Promise<Preview> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const cleanup = () => URL.revokeObjectURL(url);
    video.onerror = () => {
      cleanup();
      reject(new Error('Не вдалося прочитати відео'));
    };
    video.onloadeddata = () => {
      video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
    };
    video.onseeked = () => {
      drawToJpeg(video, video.videoWidth, video.videoHeight)
        .then((blob) => resolve({ blob, width: video.videoWidth, height: video.videoHeight }))
        .catch(reject)
        .finally(cleanup);
    };
    video.src = url;
  });
}

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

/** MIME аудіо за розширенням: браузери називають M4A і WAV по-різному. */
export function audioMime(fileName: string): string | null {
  return AUDIO_MIME[fileName.split('.').pop()?.toLowerCase() ?? ''] ?? null;
}

const PEAKS = 400;
/** Більші файли не розкодовуємо: це з'їло б забагато пам'яті (хвилі просто не буде). */
const MAX_DECODE_BYTES = 80 * 1024 * 1024;

/** Рівні гучності (0..1) для малюнка хвилі. */
export function computePeaks(samples: Float32Array, count = PEAKS): number[] {
  const size = Math.max(1, Math.floor(samples.length / count));
  const peaks: number[] = [];
  for (let i = 0; i < count && i * size < samples.length; i++) {
    let max = 0;
    const stop = Math.min(samples.length, (i + 1) * size);
    for (let j = i * size; j < stop; j += 8) max = Math.max(max, Math.abs(samples[j]!));
    peaks.push(max);
  }
  const top = Math.max(...peaks, 0.001);
  return peaks.map((p) => Math.round((p / top) * 100) / 100);
}

function audioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : null);
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

async function readAudio(file: File): Promise<{ duration: number | null; peaks: number[] | null }> {
  if (file.size > MAX_DECODE_BYTES) return { duration: await audioDuration(file), peaks: null };
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    return { duration: buffer.duration, peaks: computePeaks(buffer.getChannelData(0)) };
  } catch {
    return { duration: await audioDuration(file), peaks: null };
  } finally {
    void context.close();
  }
}

async function uploadAudio(file: File, mime: string): Promise<Media> {
  const info = await readAudio(file);
  const key = await uploadFile(file, 'audio', file.name, mime);
  return api.post(
    '/media',
    {
      key,
      name: file.name.replace(/\.[^.]+$/, '') || file.name,
      duration: info.duration || null,
      peaks: info.peaks,
    },
    MediaZ,
  );
}

/** Повний цикл: оригінал + мініатюра → запис у бібліотеці фонів. */
export async function uploadMedia(file: File, extra: { isLogo?: boolean } = {}): Promise<Media> {
  const audio = audioMime(file.name);
  if (audio && !file.type.startsWith('video/')) return uploadAudio(file, audio);
  const isVideo = file.type.startsWith('video/');
  const preview = await (isVideo ? videoPreview(file) : imagePreview(file)).catch(() => null);
  const key = await uploadFile(file, isVideo ? 'video' : 'image', file.name, file.type);
  const thumbKey = preview
    ? await uploadFile(preview.blob, 'thumb', 'thumb.jpg', 'image/jpeg')
    : null;
  return api.post(
    '/media',
    {
      key,
      thumbKey,
      name: file.name,
      width: preview?.width ?? null,
      height: preview?.height ?? null,
      ...extra,
    },
    MediaZ,
  );
}
