// Відео за посиланням: сторінка Mixkit (лише вільна ліцензія) або пряма адреса файлу.
import { load } from './mixkit';
import type { Ctx } from '../context';
import { UserError } from '../errors';
import { assertAllowedByRobots, safeFetch, waitForDomainSlot } from '../scrapers/fetcher';
import { assertHttpUrl } from '../scrapers/ssrf';

const MAX_BYTES = 200 * 1024 * 1024;

export async function downloadVideo(
  ctx: Ctx,
  raw: string,
): Promise<{ body: Buffer; name: string }> {
  const page = assertHttpUrl(raw);
  const mixkit = await load(ctx, page);
  const url = mixkit ? mixkit.files : [page.toString()];
  for (const [i, file] of url.entries()) {
    const target = assertHttpUrl(file);
    await assertAllowedByRobots(ctx, target);
    await waitForDomainSlot(ctx, target.hostname);
    const res = await safeFetch(target.toString(), ctx.env.SCRAPER_USER_AGENT, MAX_BYTES, 180_000);
    if (res.status !== 200) {
      if (i < url.length - 1) continue;
      throw new UserError(`Сайт не віддав відео (код ${res.status})`);
    }
    if (!isVideo(res.body))
      throw new UserError(
        'За цим посиланням немає відео. Потрібна сторінка відео на mixkit.co або пряме посилання на файл MP4 чи WebM.',
      );
    const base = decodeURIComponent(target.pathname.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
    return { body: res.body, name: mixkit?.name ?? (base || 'Відео') };
  }
  throw new UserError('Сайт не віддав відео');
}

export function isVideo(body: Buffer): boolean {
  return (
    body.subarray(4, 8).toString('latin1') === 'ftyp' ||
    body.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  );
}
