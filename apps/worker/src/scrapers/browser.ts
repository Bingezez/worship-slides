// Рендер сторінок, де текст з'являється лише після виконання JavaScript (Playwright).
import type { Browser } from 'playwright';
import { UserError } from '../errors';
import { assertPublicHost } from './ssrf';

export async function launchBrowser(): Promise<Browser> {
  const { chromium } = await import('playwright');
  try {
    return await chromium.launch({ headless: true });
  } catch (err) {
    throw new Error(
      `Не вдалося запустити Chromium. Встановіть його командою "pnpm exec playwright install chromium". ${String(err)}`,
    );
  }
}

const HEAVY = new Set(['image', 'media', 'font']);

export async function renderPage(url: string, userAgent: string): Promise<string> {
  let browser: Browser;
  try {
    browser = await launchBrowser();
  } catch {
    throw new UserError(
      'Цю сторінку не вдалося прочитати автоматично. Скопіюйте текст і вставте його вручну.',
    );
  }
  try {
    const context = await browser.newContext({ userAgent, locale: 'uk-UA' });
    const page = await context.newPage();

    // Картинки та відео не потрібні; запити у приватні мережі блокуємо (SSRF).
    const hostOk = new Map<string, boolean>();
    await page.route('**/*', async (route) => {
      const request = route.request();
      if (HEAVY.has(request.resourceType())) return route.abort();
      let target: URL;
      try {
        target = new URL(request.url());
      } catch {
        return route.abort();
      }
      if (target.protocol !== 'http:' && target.protocol !== 'https:') return route.continue();
      let ok = hostOk.get(target.hostname);
      if (ok === undefined) {
        ok = await assertPublicHost(target.hostname).then(
          () => true,
          () => false,
        );
        hostOk.set(target.hostname, ok);
      }
      return ok ? route.continue() : route.abort();
    });

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => undefined);
    return await page.content();
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError('Не вдалося відкрити сторінку. Скопіюйте текст і вставте його вручну.');
  } finally {
    await browser.close();
  }
}
