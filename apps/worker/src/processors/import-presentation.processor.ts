// Імпорт PPTX/PDF у сетліст (розділ 12.3):
// .pptx → PDF (LibreOffice або PowerPoint) чи одразу PNG (вбудований рендерер) → PNG-сторінки → сховище.
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ImportPresentationJobData, Presentation } from '@ws/shared';
import type { Ctx } from '../context';
import { UserError } from '../errors';
import { convertPptx, findCommand } from '../presentation/pptx';
import { importFailed, importProgress } from './jobs';

const run = promisify(execFile);
const MAX_PAGES = 300;
/** PDF → PNG: pdftoppm (poppler), а якщо його немає — рендер через pdf.js. */
async function pdfToPngs(dir: string, pdfPath: string): Promise<Buffer[]> {
  if (await findCommand(['pdftoppm'], '-v')) {
    await run('pdftoppm', ['-png', '-r', '150', pdfPath, path.join(dir, 'page')], {
      timeout: 300_000,
    });
    const files = (await readdir(dir))
      .filter((f) => /^page-\d+\.png$/.test(f))
      .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
    if (files.length > MAX_PAGES)
      throw new UserError(`У презентації забагато сторінок (більше ${MAX_PAGES})`);
    return Promise.all(files.map((f) => readFile(path.join(dir, f))));
  }

  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(await readFile(pdfPath)) });
  try {
    const total = (await parser.getInfo()).total;
    if (total > MAX_PAGES)
      throw new UserError(`У презентації забагато сторінок (більше ${MAX_PAGES})`);
    const pages: Buffer[] = [];
    for (let n = 1; n <= total; n++) {
      const shot = await parser.getScreenshot({
        partial: [n],
        desiredWidth: 1920,
        imageDataUrl: false,
        imageBuffer: true,
      });
      const data = shot.pages[0]?.data;
      if (data) pages.push(Buffer.from(data));
    }
    return pages;
  } finally {
    await parser.destroy();
  }
}

export async function processImportPresentation(
  ctx: Ctx,
  data: ImportPresentationJobData,
): Promise<void> {
  const job = await ctx.prisma.importJob.findUnique({ where: { id: data.importJobId } });
  if (!job) return;
  const input = job.input as { fileKey: string; fileName: string };
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ws-presentation-'));
  try {
    await importProgress(ctx, job, 'fetching');
    const isPptx = input.fileKey.toLowerCase().endsWith('.pptx');
    const source = path.join(dir, isPptx ? 'input.pptx' : 'input.pdf');
    await writeFile(source, await ctx.storage.get(input.fileKey));

    await importProgress(ctx, job, 'cleaning');
    let pngs: Buffer[];
    if (isPptx) {
      const converted = await convertPptx(dir, source, ctx.env.PPTX_CONVERTER);
      pngs = converted.kind === 'pdf' ? await pdfToPngs(dir, converted.path) : converted.pages;
    } else {
      pngs = await pdfToPngs(dir, source);
    }
    if (pngs.length === 0) throw new UserError('У файлі не знайдено жодної сторінки');

    const pages: string[] = [];
    for (const [i, png] of pngs.entries()) {
      const key = `presentations/${job.teamId}/${job.id}/page-${i + 1}.png`;
      await ctx.storage.put(key, png, { contentType: 'image/png' });
      pages.push(key);
    }

    const result: Presentation = { name: input.fileName.replace(/\.(pptx|pdf)$/i, ''), pages };
    await ctx.prisma.importJob.update({ where: { id: job.id }, data: { result } });
    await ctx.storage.delete(input.fileKey).catch(() => undefined);
    await importProgress(ctx, job, 'done');
  } catch (err) {
    await importFailed(ctx, job, err, 'Не вдалося обробити презентацію');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
