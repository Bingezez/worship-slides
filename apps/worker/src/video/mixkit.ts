import type { Ctx } from '../context';
import { UserError } from '../errors';
import { fetchHtml } from '../scrapers/fetcher';

/** Сторінка відео на Mixkit → файли (від кращого) і назва; null — інший сайт. */
export async function load(ctx: Ctx, page: URL): Promise<{ files: string[]; name: string } | null> {
  if (page.hostname.replace(/^www\./, '') !== 'mixkit.co') return null;
  const match = /^\/free-stock-video\/([a-z0-9-]+)-(\d+)\/?$/.exec(page.pathname);
  if (!match)
    throw new UserError('Відкрийте сторінку одного відео на mixkit.co і скопіюйте її адресу.');
  const { html } = await fetchHtml(ctx, page.toString());
  if (!isFree(html))
    throw new UserError('Це відео дозволене лише для особистого використання. Виберіть інше.');
  const id = match[2]!;
  const name = match[1]!.replaceAll('-', ' ');
  return {
    files: [1080, 720].map((q) => `https://assets.mixkit.co/videos/${id}/${id}-${q}.mp4`),
    name: name[0]!.toUpperCase() + name.slice(1),
  };
}

/** Кнопка ліцензії на сторінці має вказувати саме вільну. */
export function isFree(html: string): boolean {
  const found = new Set([...html.matchAll(/data-license="(video\w+)"/g)].map((m) => m[1]));
  return found.size === 1 && found.has('videoFree');
}
