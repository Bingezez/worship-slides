import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import type { ImportAudioJobData } from '@ws/shared';
import path from 'node:path';
import { saveAudio } from '../audio/library';
import { fetchAudio } from '../audio/source';
import type { Ctx } from '../context';
import { importFailed, importProgress } from './jobs';

/** Посилання YouTube або Spotify → аудіо в медіатеці. */
export async function processImportAudio(ctx: Ctx, data: ImportAudioJobData): Promise<void> {
  const job = await ctx.prisma.importJob.findUnique({ where: { id: data.importJobId } });
  if (!job) return;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ws-audio-'));
  try {
    await importProgress(ctx, job, 'fetching');
    const { url } = job.input as { url: string };
    const { file, title } = await fetchAudio(ctx, url, dir);
    const media = await saveAudio(ctx, job.teamId, file, title);
    await ctx.prisma.importJob.update({
      where: { id: job.id },
      data: { result: { kind: 'audio', mediaId: media.id } },
    });
    await importProgress(ctx, job, 'done');
  } catch (err) {
    await importFailed(ctx, job, err, 'Не вдалося завантажити аудіо');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
