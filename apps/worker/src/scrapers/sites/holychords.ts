import type { SiteAdapter } from '../base.adapter';
import { htmlToText, parseHtml } from '../html';

/**
 * holychords.pro — тексти з акордами (перевірено 2026-10-03).
 *
 * Сторінка пісні (/12345):
 *  - текст з акордами й підписами секцій — <pre id="music_text" itemprop="lyrics">, тональність у class;
 *  - назва — h2.t-worship-leader__marquee__headline (прихований span-водяний знак відкидає htmlToText);
 *  - виконавець — h5.t-worship-leader__marquee__headline a;
 *  - BPM — «<b>BPM:</b> 140», відео — iframe.video-box.
 * Сторінки-добірки (/playlist/ID, /artist/ID, /album/ID…): список <div class="music_item">.
 * Акорди прибирає pre-clean, секції розмічає ШІ або евристика.
 */
const clean = (el: Element | null | undefined) =>
  el?.textContent?.replace(/\s+/g, ' ').trim() || undefined;

const KEY = /^[A-H][#b]?m?$/;

export const holychords: SiteAdapter = {
  domains: ['holychords.pro'],
  needsBrowser: false,

  extract(html, url) {
    const doc = parseHtml(html, url);
    const lyrics = doc.querySelector('pre#music_text, pre[itemprop="lyrics"]');
    const rawText = lyrics ? htmlToText(lyrics) : '';
    if (!rawText) return null;

    const key = [...(lyrics!.getAttribute('class') ?? '').split(/\s+/)].find((c) => KEY.test(c));
    const bpmMatch = /BPM:\s*<\/b>\s*(\d{2,3})/i.exec(html) ?? /BPM:?\s*(\d{2,3})/i.exec(html);
    const tempo = bpmMatch ? Number(bpmMatch[1]) : undefined;
    const video = doc.querySelector('iframe.video-box')?.getAttribute('src') ?? undefined;
    const title = doc.querySelector('h2.t-worship-leader__marquee__headline');

    return {
      title: title ? htmlToText(title) || undefined : undefined,
      author: clean(doc.querySelector('h5.t-worship-leader__marquee__headline a')),
      key,
      tempo: tempo && tempo >= 20 && tempo <= 400 ? tempo : undefined,
      videoUrl: video ? youtubeWatchUrl(video) : undefined,
      rawText,
    };
  },

  extractCollection(html, url) {
    const doc = parseHtml(html, url);
    if (doc.querySelector('pre#music_text')) return null; // це сторінка пісні
    const items = Array.from(doc.querySelectorAll('div.music_item'));
    if (items.length === 0) return null;

    const songs = items.flatMap((item) => {
      const link = item.querySelector('.media-body a[href]');
      const href = link?.getAttribute('href');
      const title = clean(link);
      if (!href || !title) return [];
      const author =
        clean(item.querySelector('.media-body .text-muted'))?.replace(/\s*\d{1,2}:\d{2}.*$/, '') ??
        null;
      return [{ url: new URL(href, url).toString(), title, author: author || null }];
    });
    const seen = new Set<string>();
    const unique = songs.filter((s) => !seen.has(s.url) && seen.add(s.url));
    if (unique.length === 0) return null;

    const name =
      clean(doc.querySelector('h2.t-worship-leader__marquee__headline')) ??
      doc.title.replace(/^Плейлист\s+/i, '').trim() ??
      'Добірка';
    return { name, songs: unique };
  },
};

/** youtube.com/embed/ID?… → https://www.youtube.com/watch?v=ID */
function youtubeWatchUrl(src: string): string {
  const match = /youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/.exec(src);
  return match ? `https://www.youtube.com/watch?v=${match[1]}` : src;
}
