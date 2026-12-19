import { ImportedSongZ, ImportJobZ, JobIdZ, type ImportedSong } from '@ws/shared';
import { api } from './api';
import { uploadFile } from './upload';

const FILE_MIME: Record<string, string> = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  txt: 'text/plain',
};
export const LYRICS_ACCEPT = '.pptx,.docx,.pdf,.txt';
/** MIME файлу зі словами за розширенням; null — не підтримується. */
export const lyricsMime = (fileName: string): string | null =>
  FILE_MIME[fileName.split('.').pop()?.toLowerCase() ?? ''] ?? null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const POLL_MS = 1000;
const TIMEOUT_MS = 120_000;

/** Схоже на посилання (а не на текст пісні). */
export const looksLikeUrl = (value: string): boolean =>
  /^https?:\/\/\S+$/i.test(value.trim()) && !value.trim().includes('\n');

/**
 * Швидке додавання пісні: посилання або вставлений текст → імпорт → одразу в бібліотеку.
 * Повертає збережену пісню (songId) з попередженнями розмітки.
 */
export async function quickImport(
  input: string,
  tags: string[] = [],
): Promise<ImportedSong & { songId: string }> {
  const value = input.trim();
  const { jobId } = looksLikeUrl(value)
    ? await api.post('/import/url', { url: value, autoSave: { tags } }, JobIdZ)
    : await api.post('/import/text', { text: value, autoSave: { tags } }, JobIdZ);
  return waitForSong(jobId);
}

/** Слова з презентації або документа → пісня в бібліотеці. */
export async function quickImportFile(file: File): Promise<ImportedSong & { songId: string }> {
  const mime = lyricsMime(file.name);
  if (!mime) throw new Error('Підтримуються файли .pptx, .docx, .pdf і .txt');
  const key = await uploadFile(file, 'import', file.name, mime);
  const { jobId } = await api.post(
    '/import/file',
    { key, fileName: file.name, autoSave: { tags: [] } },
    JobIdZ,
  );
  return waitForSong(jobId);
}

async function waitForSong(jobId: string): Promise<ImportedSong & { songId: string }> {
  const deadline = Date.now() + TIMEOUT_MS;
  for (;;) {
    await sleep(POLL_MS);
    const job = await api.get(`/import/jobs/${jobId}`, ImportJobZ);
    if (job.status === 'failed') throw new Error(job.error ?? 'Не вдалося імпортувати пісню');
    if (job.status === 'done') {
      if (job.kind === 'collection') {
        throw new Error('Це посилання на плейлист. Імпортуйте його через «Пісні → Додати пісню».');
      }
      const song = ImportedSongZ.parse(job.result);
      if (!song.songId) throw new Error('Пісню не збережено');
      return { ...song, songId: song.songId };
    }
    if (Date.now() > deadline) throw new Error('Імпорт триває надто довго. Спробуйте ще раз.');
  }
}
