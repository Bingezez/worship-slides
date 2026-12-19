// Завантаження сторінок за правилами скрапінгу (розділ 6.4):
// robots.txt, rate-limit 1 запит / N с на домен, кеш HTML у Redis на 24 год, власний User-Agent.
import { createHash } from 'node:crypto';
import robotsParser from 'robots-parser';
import { Agent, fetch as undiciFetch } from 'undici';
import type { Ctx } from '../context';
import { UserError } from '../errors';
import { assertHttpUrl, guardedLookup } from './ssrf';

const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const HTML_CACHE_SECONDS = 24 * 3600;
const REQUEST_TIMEOUT_MS = 20_000;

// Адреса перевіряється в момент з'єднання — приватні мережі недосяжні навіть через редирект чи DNS rebinding.
const agent = new Agent({
  connect: { lookup: guardedLookup as never, timeout: 10_000 },
  headersTimeout: 15_000,
  bodyTimeout: 15_000,
});

export type FetchedPage = { url: string; status: number; contentType: string; body: Buffer };

export async function safeFetch(
  rawUrl: string,
  userAgent: string,
  maxBytes = MAX_HTML_BYTES,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<FetchedPage> {
  let url = assertHttpUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Awaited<ReturnType<typeof undiciFetch>>;
    try {
      res = await undiciFetch(url, {
        dispatcher: agent,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'user-agent': userAgent,
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
          'accept-language': 'uk,ru;q=0.8,en;q=0.6',
        },
      });
    } catch (err) {
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code === 'ESSRF')
        throw new UserError('Це посилання веде у приватну мережу і не може бути імпортоване');
      throw new UserError(
        'Не вдалося завантажити сторінку. Перевірте посилання або вставте текст вручну.',
      );
    }

    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      url = assertHttpUrl(new URL(location, url).toString());
      continue;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    if (res.body) {
      for await (const chunk of res.body) {
        size += chunk.length;
        if (size > maxBytes) throw new UserError('Файл або сторінка завеликі для імпорту');
        chunks.push(Buffer.from(chunk));
      }
    }
    return {
      url: url.toString(),
      status: res.status,
      contentType: res.headers.get('content-type') ?? '',
      body: Buffer.concat(chunks),
    };
  }
  throw new UserError('Забагато перенаправлень');
}

/** Декодує HTML з урахуванням кодування (на старих сайтах часто windows-1251). */
export function decodeHtml(body: Buffer, contentType: string): string {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(contentType)?.[1];
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(
    body.subarray(0, 4096).toString('latin1'),
  )?.[1];
  for (const label of [fromHeader, fromMeta, 'utf-8']) {
    if (!label) continue;
    try {
      return new TextDecoder(label).decode(body);
    } catch {
      // невідоме кодування — пробуємо наступне
    }
  }
  return body.toString('utf8');
}

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Чекає, доки для домену звільниться слот (1 запит / SCRAPER_RATE_LIMIT_MS). */
export async function waitForDomainSlot(ctx: Ctx, host: string): Promise<void> {
  const key = `rl:scrape:${host}`;
  for (let i = 0; i < 20; i++) {
    const ok = await ctx.redis.set(key, '1', 'PX', ctx.env.SCRAPER_RATE_LIMIT_MS, 'NX');
    if (ok) return;
    const ttl = await ctx.redis.pttl(key);
    await sleep(Math.max(50, ttl) + 25);
  }
  throw new UserError('Сайт зараз перевантажений запитами. Спробуйте за хвилину.');
}

/** Поважаємо robots.txt; якщо файлу немає або він недоступний — вважаємо, що дозволено. */
export async function assertAllowedByRobots(ctx: Ctx, url: URL): Promise<void> {
  const robotsUrl = `${url.origin}/robots.txt`;
  const cacheKey = `robots:${url.origin}`;
  let text = await ctx.redis.get(cacheKey);
  if (text === null) {
    try {
      await waitForDomainSlot(ctx, url.hostname);
      const res = await safeFetch(robotsUrl, ctx.env.SCRAPER_USER_AGENT, 512 * 1024);
      text = res.status === 200 ? decodeHtml(res.body, res.contentType) : '';
    } catch {
      text = '';
    }
    await ctx.redis.set(cacheKey, text, 'EX', HTML_CACHE_SECONDS);
  }
  if (!text) return;
  if (
    robotsParser(robotsUrl, text).isAllowed(url.toString(), ctx.env.SCRAPER_USER_AGENT) === false
  ) {
    throw new UserError(
      'Сайт забороняє автоматичне читання цієї сторінки (robots.txt). Скопіюйте текст і вставте його вручну.',
    );
  }
}

/** HTML сторінки: кеш → robots.txt → rate-limit → запит. */
export async function fetchHtml(ctx: Ctx, rawUrl: string): Promise<{ html: string; url: string }> {
  const url = assertHttpUrl(rawUrl);
  const cacheKey = `html:${sha(url.toString())}`;
  const cached = await ctx.redis.get(cacheKey);
  if (cached) return JSON.parse(cached) as { html: string; url: string };

  await assertAllowedByRobots(ctx, url);
  await waitForDomainSlot(ctx, url.hostname);
  const res = await safeFetch(url.toString(), ctx.env.SCRAPER_USER_AGENT);
  if (res.status === 403 || res.status === 429 || res.status === 503) {
    throw new UserError(
      'Сайт заблокував автоматичний запит. Скопіюйте текст і вставте його вручну.',
    );
  }
  if (res.status >= 400) throw new UserError(`Сторінку не знайдено (код ${res.status})`);

  const page = { html: decodeHtml(res.body, res.contentType), url: res.url };
  await ctx.redis.set(cacheKey, JSON.stringify(page), 'EX', HTML_CACHE_SECONDS);
  return page;
}
