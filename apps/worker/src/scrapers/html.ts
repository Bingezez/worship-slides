// HTML → текст зі збереженням переносів рядків (textContent їх губить) і загальний витяг тексту пісні.
import { Readability } from '@mozilla/readability';
import { JSDOM, VirtualConsole } from 'jsdom';
import type { Extracted } from './base.adapter';

const SKIP = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'BUTTON',
  'NAV',
  'FOOTER',
  'HEADER',
  'ASIDE',
  'FORM',
  'IFRAME',
  'SELECT',
  'TEXTAREA',
  'TEMPLATE',
]);
const PARAGRAPH = new Set([
  'P',
  'PRE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'UL',
  'OL',
  'TABLE',
]);
const BLOCK = new Set(['DIV', 'LI', 'TR', 'SECTION', 'ARTICLE', 'MAIN', 'DD', 'DT']);

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

export function parseHtml(html: string, url?: string): Document {
  // Скрипти не виконуються; помилки CSS-парсера jsdom не цікаві.
  return new JSDOM(html, { url, virtualConsole: new VirtualConsole() }).window.document;
}

const HIDDEN_CLASSES = new Set(['d-none', 'hidden', 'sr-only', 'visually-hidden', 'invisible']);

/** Приховані елементи (водяні знаки, текст для скрінрідерів) у текст пісні не потрапляють. */
function isHidden(el: Element): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
  const style = el.getAttribute('style') ?? '';
  if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)) return true;
  return (el.getAttribute('class') ?? '').split(/\s+/).some((c) => HIDDEN_CLASSES.has(c));
}

export function htmlToText(root: Node): string {
  let out = '';
  const walk = (node: Node, preformatted: boolean): void => {
    if (node.nodeType === TEXT_NODE) {
      const text = node.textContent ?? '';
      out += preformatted ? text : text.replace(/\s+/g, ' ');
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const tag = (node as Element).tagName.toUpperCase();
    if (SKIP.has(tag) || isHidden(node as Element)) return;
    if (tag === 'BR') {
      out += '\n';
      return;
    }
    const gap = PARAGRAPH.has(tag) ? '\n\n' : BLOCK.has(tag) ? '\n' : '';
    out += gap;
    for (const child of Array.from(node.childNodes)) walk(child, preformatted || tag === 'PRE');
    out += gap;
  };
  walk(root, false);

  return out
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Селектори, під якими сайти найчастіше тримають текст пісні. */
const LYRICS_SELECTORS = [
  '[itemprop="lyrics"]',
  'pre',
  '[class*="lyric"]',
  '[id*="lyric"]',
  '[class*="song-text"]',
  '[class*="song_text"]',
  '[class*="songtext"]',
  '[class*="text-song"]',
  '[class*="song-body"]',
].join(',');

const lineCount = (text: string) => text.split('\n').filter((l) => l.trim()).length;

export function pageTitle(doc: Document): string | undefined {
  const og = doc.querySelector('meta[property="og:title"]')?.getAttribute('content');
  const h1 = doc.querySelector('h1');
  const title = (og || (h1 ? htmlToText(h1) : '') || doc.title || '').replace(/\s+/g, ' ').trim();
  return title || undefined;
}

/**
 * Загальний шлях для сайтів без адаптера:
 * 1) блок, схожий на текст пісні; 2) Readability; 3) увесь body.
 */
export function extractGeneric(html: string, url: string): Extracted | null {
  const doc = parseHtml(html, url);
  const title = pageTitle(doc);

  let best = '';
  for (const el of Array.from(doc.querySelectorAll(LYRICS_SELECTORS))) {
    const text = htmlToText(el);
    if (lineCount(text) >= 4 && text.length > best.length) best = text;
  }
  if (best.length >= 80) return { title, rawText: best };

  try {
    const article = new Readability(doc.cloneNode(true) as Document).parse();
    if (article?.content) {
      const text = htmlToText(parseHtml(article.content).body);
      if (text.length >= 80) return { title: article.title?.trim() || title, rawText: text };
    }
  } catch {
    // Readability не впорався — пробуємо body
  }

  const body = doc.body ? htmlToText(doc.body) : '';
  return body.length >= 40 ? { title, rawText: body } : null;
}
