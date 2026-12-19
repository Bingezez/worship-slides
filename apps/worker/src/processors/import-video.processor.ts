import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ImportVideoJobData } from '@ws/shared';
import type { Ctx } from '../context';
import { UserError } from '../errors';
import { makeLoop } from '../video/loop';
import { downloadVideo } from '../video/source';
import { importFailed, importProgress } from './jobs';

type Input = { url?: string; mediaId?: string; dark: boolean };

/** Посилання або відео з медіатеки → новий циклічний фон. Оригінал не змінюється. */
export async function processImportVideo(ctx: Ctx, data: ImportVideoJobData): Promise<void> {
  const job = await ctx.prisma.importJob.findUnique({ where: { id: data.importJobId } });
  if (!job) return;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ws-video-'));
  try {
    await importProgress(ctx, job, 'fetching');
    const input = job.input as Input;
    let body: Buffer;
    let name: string;
    if (input.mediaId) {
      const media = await ctx.prisma.media.findFirst({
        where: { id: input.mediaId, teamId: job.teamId, type: 'VIDEO' },
      });
      if (!media) throw new UserError('Відео не знайдено');
      body = await ctx.storage.get(media.key);
      name = `${media.name} (${input.dark ? 'темний цикл' : 'цикл'})`;
    } else {
      ({ body, name } = await downloadVideo(ctx, input.url ?? ''));
    }
    const source = path.join(dir, 'source');
    const output = path.join(dir, 'out.mp4');
    const thumb = path.join(dir, 'thumb.jpg');
    await writeFile(source, body);
    await importProgress(ctx, job, 'cleaning');
    await makeLoop(source, output, thumb, input.dark);

    const base = `media/${job.teamId}/${randomBytes(12).toString('hex')}`;
    const video = await readFile(output);
    await ctx.storage.put(`${base}.mp4`, video, { contentType: 'video/mp4' });
    await ctx.storage.put(`${base}-t.jpg`, await readFile(thumb), { contentType: 'image/jpeg' });
    const media = await ctx.prisma.media.create({
      data: {
        teamId: job.teamId,
        type: 'VIDEO',
        name: name.slice(0, 200),
        key: `${base}.mp4`,
        thumbKey: `${base}-t.jpg`,
        mime: 'video/mp4',
        size: video.length,
        width: 1920,
        height: 1080,
      },
    });
    await ctx.prisma.importJob.update({
      where: { id: job.id },
      data: { result: { kind: 'video', mediaId: media.id } },
    });
    await importProgress(ctx, job, 'done');
  } catch (err) {
    await importFailed(ctx, job, err, 'Не вдалося додати відео');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
