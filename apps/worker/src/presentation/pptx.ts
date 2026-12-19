// PPTX → сторінки. Три способи, від найточнішого до запасного:
//   1. LibreOffice (сервер, Docker):       .pptx → .pdf
//   2. Microsoft PowerPoint на macOS:      .pptx → .pdf через AppleScript (вигляд 1:1)
//   3. вбудований рендерер у Chromium:     .pptx → PNG напряму (без сторонніх програм;
//      складна розмітка та шрифти можуть відрізнятися від оригіналу)
// PPTX_CONVERTER у .env дозволяє вибрати спосіб примусово.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { log } from '../context';
import { UserError } from '../errors';
import { launchBrowser } from '../scrapers/browser';

const run = promisify(execFile);

export type PptxConverter = 'auto' | 'libreoffice' | 'powerpoint' | 'builtin';
export type PptxResult = { kind: 'pdf'; path: string } | { kind: 'png'; pages: Buffer[] };

const SOFFICE_CANDIDATES = [
  'soffice',
  'libreoffice',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
];
const POWERPOINT_APP = '/Applications/Microsoft PowerPoint.app';
/** Каталог, до якого PowerPoint (пісочниця macOS) має доступ без запитів дозволу. */
const OFFICE_CONTAINER = path.join(os.homedir(), 'Library/Group Containers/UBF8T346G9.Office');
const MAX_SLIDES = 300;

export async function findCommand(
  candidates: string[],
  versionArg: string,
): Promise<string | null> {
  for (const cmd of candidates) {
    try {
      await run(cmd, [versionArg], { timeout: 15_000 });
      return cmd;
    } catch {
      // немає в системі — пробуємо наступний
    }
  }
  return null;
}

// ── 1. LibreOffice ───────────────────────────────────────────────────────────

async function viaLibreOffice(dir: string, input: string): Promise<string | null> {
  const soffice = await findCommand(SOFFICE_CANDIDATES, '--version');
  if (!soffice) return null;
  await run(
    soffice,
    [
      '--headless',
      `-env:UserInstallation=file://${path.join(dir, 'lo-profile')}`,
      '--convert-to',
      'pdf',
      '--outdir',
      dir,
      input,
    ],
    { timeout: 180_000 },
  );
  const pdf = input.replace(/\.pptx$/i, '.pdf');
  return existsSync(pdf) ? pdf : null;
}

// ── 2. Microsoft PowerPoint (macOS) ──────────────────────────────────────────

/** Експорт у PDF асинхронний, тому сценарій чекає, доки файл з'явиться і перестане рости. */
const POWERPOINT_SCRIPT = `
on run argv
  set inPath to item 1 of argv
  set outPath to item 2 of argv
  set wasRunning to application "Microsoft PowerPoint" is running
  tell application "Microsoft PowerPoint"
    launch
    set openCount to count of presentations
    open (POSIX file inPath)
    repeat 150 times
      if (count of presentations) > openCount then exit repeat
      delay 0.2
    end repeat
    if (count of presentations) is openCount then error "presentation did not open"
    save active presentation in (POSIX file outPath) as save as PDF
  end tell
  set lastSize to -1
  set stable to false
  repeat 300 times
    delay 0.5
    try
      set currentSize to (do shell script "stat -f %z " & quoted form of outPath) as integer
      if currentSize > 0 and currentSize = lastSize then
        set stable to true
        exit repeat
      end if
      set lastSize to currentSize
    end try
  end repeat
  tell application "Microsoft PowerPoint"
    close active presentation saving no
    if not wasRunning then quit
  end tell
  if not stable then error "PDF was not created"
  return "ok"
end run
`;

export const hasPowerPoint = (): boolean =>
  process.platform === 'darwin' && existsSync(POWERPOINT_APP) && existsSync(OFFICE_CONTAINER);

async function viaPowerPoint(dir: string, input: string): Promise<string | null> {
  if (!hasPowerPoint()) return null;
  // PowerPoint працює в пісочниці: файли кладемо в її спільний каталог, інакше macOS питатиме дозвіл.
  const work = path.join(OFFICE_CONTAINER, 'WorshipSlides', path.basename(dir));
  const source = path.join(work, 'input.pptx');
  const target = path.join(work, 'output.pdf');
  const script = path.join(dir, 'convert.applescript');
  try {
    await mkdir(work, { recursive: true });
    await copyFile(input, source);
    await writeFile(script, POWERPOINT_SCRIPT);
    await run('osascript', [script, source, target], { timeout: 240_000 });
    if ((await stat(target)).size === 0) return null;
    const pdf = path.join(dir, 'from-powerpoint.pdf');
    await copyFile(target, pdf);
    return pdf;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// ── 3. Вбудований рендерер (Chromium + pptx-preview) ─────────────────────────

const WIDTH = 1920;
const HEIGHT = 1080;

declare global {
  var pptxPreview: {
    init(
      dom: HTMLElement,
      options: { width: number; height: number; mode: 'slide' | 'list' },
    ): {
      preview(file: ArrayBuffer): Promise<unknown>;
      renderSingleSlide(index: number): void;
      slideCount: number;
    };
  };
}

export async function renderWithChromium(input: string): Promise<Buffer[]> {
  const file = await readFile(input);
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
    await page.setContent(
      `<!doctype html><html><head><style>
        body { margin: 0; background: #000; }
        /* кнопки гортання і лічильник бібліотеки на слайді не потрібні */
        .pptx-preview-wrapper-next, .pptx-preview-wrapper-pagination { display: none !important; }
      </style></head><body><div id="root"></div></body></html>`,
    );
    await page.addScriptTag({ path: require.resolve('pptx-preview/dist/pptx-preview.umd.js') });

    const count = await page.evaluate(
      async ({ base64, width, height }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const previewer = globalThis.pptxPreview.init(document.getElementById('root')!, {
          width,
          height,
          mode: 'slide',
        });
        (globalThis as unknown as { __previewer: typeof previewer }).__previewer = previewer;
        try {
          await previewer.preview(bytes.buffer);
        } catch {
          return 0;
        }
        return previewer.slideCount ?? 0;
      },
      { base64: file.toString('base64'), width: WIDTH, height: HEIGHT },
    );
    if (count === 0) {
      throw new UserError(
        'Цей PPTX не вдалося прочитати вбудованим рендерером. Збережіть презентацію як PDF і завантажте її.',
      );
    }
    if (count > MAX_SLIDES)
      throw new UserError(`У презентації забагато слайдів (більше ${MAX_SLIDES})`);

    const pages: Buffer[] = [];
    for (let index = 0; index < count; index++) {
      await page.evaluate(async (i) => {
        const previewer = (
          globalThis as unknown as { __previewer: { renderSingleSlide(n: number): void } }
        ).__previewer;
        previewer.renderSingleSlide(i);
        await document.fonts.ready;
        await Promise.all(
          [...document.images].map((img) =>
            img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)),
          ),
        );
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, index);
      pages.push(
        await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }),
      );
    }
    return pages;
  } finally {
    await browser.close();
  }
}

// ── Вибір способу ────────────────────────────────────────────────────────────

export async function convertPptx(
  dir: string,
  input: string,
  converter: PptxConverter = 'auto',
): Promise<PptxResult> {
  const attempt = async (
    name: string,
    fn: () => Promise<string | null>,
  ): Promise<PptxResult | null> => {
    try {
      const pdf = await fn();
      if (pdf) {
        log.info(`PPTX → PDF: ${name}`);
        return { kind: 'pdf', path: pdf };
      }
    } catch (err) {
      log.warn(`PPTX: ${name} не впорався: ${String(err).slice(0, 300)}`);
    }
    return null;
  };

  if (converter === 'auto' || converter === 'libreoffice') {
    const result = await attempt('LibreOffice', () => viaLibreOffice(dir, input));
    if (result) return result;
    if (converter === 'libreoffice')
      throw new UserError('LibreOffice не знайдено або він не зміг конвертувати файл.');
  }
  if (converter === 'auto' || converter === 'powerpoint') {
    const result = await attempt('Microsoft PowerPoint', () => viaPowerPoint(dir, input));
    if (result) return result;
    if (converter === 'powerpoint')
      throw new UserError('PowerPoint не знайдено або він не зміг конвертувати файл.');
  }
  log.info('PPTX → PNG: вбудований рендерер (Chromium)');
  return { kind: 'png', pages: await renderWithChromium(input) };
}
