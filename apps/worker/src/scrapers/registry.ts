import type { SiteAdapter } from './base.adapter';
import { holychords } from './sites/holychords';

/**
 * Адаптери сайтів. Як додати свій — див. sites/README.md.
 * Сайти без адаптера обробляє загальний шлях (html.ts → extractGeneric).
 */
export const ADAPTERS: SiteAdapter[] = [holychords];

/**
 * Сайти, імпорт з яких вимкнено (розділ 13.3 — повага до умов сайтів).
 * holychords.pro у розмітці сторінок пише «мы запрещаем что либо копировать с нашего сайта»;
 * власник інсталяції вирішив імпортувати з нього (2026-10-03), тому домен тут не вказано.
 * Відповідальність за дотримання умов сайтів і авторських прав лежить на команді, що використовує сервіс.
 */
export const NO_COPY_DOMAINS: string[] = [];

const normalize = (hostname: string) => hostname.toLowerCase().replace(/^www\./, '');
const matches = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

export function findAdapter(
  hostname: string,
  adapters: SiteAdapter[] = ADAPTERS,
): SiteAdapter | null {
  const host = normalize(hostname);
  return adapters.find((a) => a.domains.some((d) => matches(host, d))) ?? null;
}

export function isCopyProhibited(hostname: string, domains: string[] = NO_COPY_DOMAINS): boolean {
  const host = normalize(hostname);
  return domains.some((d) => matches(host, d));
}
