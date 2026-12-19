// Слова пісні з презентації: текст слайдів PPTX у порядку показу (нотатки й картинки не читаються).
import path from 'node:path';
import JSZip from 'jszip';
import { UserError } from '../errors';
import { decodeEntities } from './preclean';

const MAX_SLIDES = 300;
const MAX_XML = 2 * 1024 * 1024;

async function read(zip: JSZip, name: string): Promise<string> {
  const file = zip.file(name);
  if (!file) return '';
  // Розпаковуємо потоково й зупиняємось на межі: захист від «zip-бомби».
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = file.nodeStream();
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_XML) {
        (stream as unknown as { destroy(): void }).destroy?.();
        reject(new UserError('Слайд у презентації завеликий'));
      } else chunks.push(chunk);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
  });
}

/**
 * Рядки одного слайда: абзаци й переноси; номер сторінки, дата й нижній напис пропускаються.
 * Один прохід по тегах (кожен символ читається раз) — навмисно «кривий» файл не підвісить розбір.
 */
export function slideLines(xml: string): string[] {
  const lines: string[] = [];
  let inShape = false;
  let skip = false;
  let inParagraph = false;
  let inText = false;
  let current = '';
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) break;
    if (inText) current += xml.slice(i, lt);
    const gt = xml.indexOf('>', lt);
    if (gt === -1) break;
    const tag = xml.slice(lt + 1, gt);
    const name = /^\/?[\w:]+/.exec(tag)?.[0] ?? '';
    if (name === 'p:sp') {
      inShape = true;
      skip = false;
    } else if (name === '/p:sp') {
      inShape = false;
    } else if (name === 'p:ph') {
      if (/type="(?:sldNum|dt|ftr)"/.test(tag)) skip = true;
    } else if (name === 'a:p') {
      inParagraph = inShape && !tag.endsWith('/');
      current = '';
    } else if (name === '/a:p') {
      if (inParagraph && !skip)
        for (const line of current.split(/[\n\v]/)) {
          const text = decodeEntities(line).trim();
          if (text) lines.push(text);
        }
      inParagraph = false;
      inText = false;
    } else if (name === 'a:t') {
      inText = inParagraph && !tag.endsWith('/');
    } else if (name === '/a:t') {
      inText = false;
    } else if (name === 'a:br' && inParagraph) {
      current += '\n';
    }
    i = gt + 1;
  }
  return lines;
}

export async function pptxSlides(buffer: Buffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buffer);
  const rels = await read(zip, 'ppt/_rels/presentation.xml.rels');
  const target = new Map<string, string>();
  for (const [tag] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(tag)?.[1];
    const to = /\bTarget="([^"]+)"/.exec(tag)?.[1];
    if (id && to) target.set(id, to.startsWith('/') ? to.slice(1) : path.posix.join('ppt', to));
  }
  const order = [
    ...(await read(zip, 'ppt/presentation.xml')).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g),
  ]
    .map((m) => target.get(m[1]!))
    .filter((name): name is string => Boolean(name));
  if (order.length > MAX_SLIDES) throw new UserError(`Забагато слайдів (понад ${MAX_SLIDES})`);
  const slides: string[][] = [];
  for (const name of order) {
    const lines = slideLines(await read(zip, name));
    if (lines.length > 0) slides.push(lines);
  }
  return slides;
}

const key = (line: string) =>
  line
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Слайди → текст пісні й назва: титульний слайд або ім'я файлу. */
export function songFromSlides(
  slides: string[][],
  fileName: string,
): { text: string; title: string } {
  const base = path.basename(fileName, path.extname(fileName)).trim();
  const first = slides[0] ?? [];
  const isTitle =
    slides.length > 1 &&
    first.length === 1 &&
    (key(first[0]!) === key(base) || slides.slice(1).every((s) => s.length > 1));
  const body = isTitle ? slides.slice(1) : slides;
  return {
    title: isTitle ? first[0]! : base,
    text: body.map((lines) => lines.join('\n')).join('\n\n'),
  };
}
