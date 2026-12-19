// PDF (розділ 12.2): worker відкриває /print/... і друкує сторінку — вигляд 1:1 з проектором.
import type { ExportJobData } from '@ws/shared';
import { log, type Ctx } from '../context';
import { userMessage } from '../errors';
import { launchBrowser } from '../scrapers/browser';
import { downloadName, exportProgress, exportTarget, fetchDeck, printToken } from './jobs';

export async function processExportPdf(ctx: Ctx, data: ExportJobData): Promise<void> {
  const job = await ctx.prisma.exportJob.findUnique({ where: { id: data.exportJobId } });
  if (!job) return;
  try {
    await exportProgress(ctx, job, 'rendering');
    const target = exportTarget(job);
    const token = printToken(ctx, job.teamId, target);
    const deck = await fetchDeck(ctx, token);

    const browser = await launchBrowser();
    let pdf: Buffer;
    try {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      const url = `${ctx.env.WEB_INTERNAL}/print/${target.kind}/${target.id}?token=${encodeURIComponent(token)}`;
      await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
      // Сторінка сама повідомляє, коли шрифти, фони та auto-fit готові.
      await page.waitForFunction('window.__PRINT_READY === true', undefined, { timeout: 90_000 });
      pdf = await page.pdf({ width: '1920px', height: '1080px', printBackground: true });
    } finally {
      await browser.close();
    }

    const fileKey = `exports/${job.teamId}/${job.id}.pdf`;
    await ctx.storage.put(fileKey, pdf);
    await exportProgress(ctx, job, 'done', { fileKey, fileName: downloadName(deck.name, 'pdf') });
  } catch (err) {
    log.error(`export ${job.id} failed:`, err);
    await exportProgress(ctx, job, 'failed', {
      error: userMessage(err, 'Не вдалося створити PDF'),
    });
  }
}
