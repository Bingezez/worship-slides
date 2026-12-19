// Посилання → аудіофайл: YouTube напряму, Spotify — назва й виконавець зі сторінки, а звук з YouTube.
import { audioSource } from '@ws/shared';
import type { Ctx } from '../context';
import { UserError } from '../errors';
import { decodeEntities } from '../text/preclean';
import { fetchHtml } from '../scrapers/fetcher';
import { downloadYoutube, searchYoutube } from './youtube';

const meta = (html: string, key: string): string | null => {
  const re = new RegExp(`<meta[^>]+(?:property|name)="${key}"[^>]+content="([^"]*)"`, 'i');
  const v = re.exec(html)?.[1];
  return v ? decodeEntities(v).trim() : null;
};

/** Назва й виконавець треку зі сторінки Spotify. */
export function spotifyTrackInfo(html: string): { title: string; artist: string | null } {
  const title = meta(html, 'og:title');
  if (!title) throw new UserError('Spotify не показав назву цієї пісні');
  const artist =
    meta(html, 'music:musician_description') ??
    meta(html, 'og:description')?.split(' · ')[0] ??
    null;
  return { title, artist };
}

export async function fetchAudio(
  ctx: Ctx,
  url: string,
  dir: string,
): Promise<{ file: string; title: string }> {
  const source = audioSource(url);
  if (!source) throw new UserError('Вставте посилання на YouTube або на пісню в Spotify');
  if (source.kind === 'youtube') return downloadYoutube(ctx.env.YTDLP_PATH, url, dir);
  const { html } = await fetchHtml(ctx, `https://open.spotify.com/track/${source.id}`);
  const { title, artist } = spotifyTrackInfo(html);
  const name = artist ? `${artist} — ${title}` : title;
  const found = await searchYoutube(ctx.env.YTDLP_PATH, name, dir);
  return { file: found.file, title: name };
}
