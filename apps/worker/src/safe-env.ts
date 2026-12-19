import os from 'node:os';

/**
 * Оточення для зовнішніх програм (ffmpeg, yt-dlp, LibreOffice…), що обробляють чужі файли:
 * без секретів застосунку (база, ключі, токени) — лише те, що потрібно для запуску.
 */
export const SAFE_ENV: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: os.tmpdir(),
  TMPDIR: os.tmpdir(),
  LANG: process.env.LANG ?? 'C.UTF-8',
};
