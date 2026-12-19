// Пайплайн URL → сирий текст пісні або перелік пісень добірки (розділ 6.1, крок 1).
import type { Ctx } from '../context';
import { UserError } from '../errors';
import type { Extracted, ExtractedCollection } from './base.adapter';
import { renderPage } from './browser';
import { fetchHtml } from './fetcher';
import { extractGeneric } from './html';
import { findAdapter, isCopyProhibited } from './registry';
import { assertHttpUrl, assertPublicHost } from './ssrf';

const MIN_TEXT_LENGTH = 200;

export type ScrapeResult =
  | ({ kind: 'song' } & Extracted)
  | ({ kind: 'collection'; sourceUrl: string } & ExtractedCollection);

export async function scrapeUrl(ctx: Ctx, rawUrl: string): Promise<ScrapeResult> {
  const url = assertHttpUrl(rawUrl);
  if (isCopyProhibited(url.hostname)) {
    throw new UserError(
      'Цей сайт забороняє копіювати свої матеріали, тому імпорт за посиланням з нього вимкнено. ' +
        'Якщо маєте право на текст — вставте його вручну.',
    );
  }
  await assertPublicHost(url.hostname);
  const adapter = findAdapter(url.hostname);

  // Статичний HTML: дешево і швидко. Браузер — лише коли без нього тексту немає.
  let extracted: Extracted | null = null;
  if (!adapter?.needsBrowser) {
    const page = await fetchHtml(ctx, url.toString());
    const collection = adapter?.extractCollection?.(page.html, page.url);
    if (collection) return { kind: 'collection', sourceUrl: url.toString(), ...collection };
    extracted = adapter?.extract(page.html, page.url) ?? extractGeneric(page.html, page.url);
  }

  if (!extracted || extracted.rawText.length < MIN_TEXT_LENGTH) {
    const html = await renderPage(url.toString(), ctx.env.SCRAPER_USER_AGENT);
    const collection = adapter?.extractCollection?.(html, url.toString());
    if (collection) return { kind: 'collection', sourceUrl: url.toString(), ...collection };
    const rendered = adapter?.extract(html, url.toString()) ?? extractGeneric(html, url.toString());
    if (rendered && rendered.rawText.length > (extracted?.rawText.length ?? 0))
      extracted = rendered;
  }

  if (!extracted || extracted.rawText.trim().length < 40) {
    throw new UserError(
      'На сторінці не знайдено тексту пісні. Скопіюйте текст і вставте його вручну.',
    );
  }
  return { kind: 'song', ...extracted };
}
