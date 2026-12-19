import { signToken } from '@ws/config';
import type { ExportJob, ImportJob } from '@ws/db';
import {
  IMPORT_KINDS,
  LiveDeckZ,
  type ExportStatus,
  type ImportKind,
  type ImportStatus,
  type LiveDeck,
} from '@ws/shared';
import { log, type Ctx } from '../context';
import { userMessage } from '../errors';

/** Оновлює статус імпорту в БД і сповіщає пульт через сокети. */
export async function importProgress(
  ctx: Ctx,
  job: Pick<ImportJob, 'id' | 'teamId' | 'kind'>,
  status: ImportStatus,
  error: string | null = null,
): Promise<void> {
  await ctx.prisma.importJob.update({ where: { id: job.id }, data: { status, error } });
  await ctx.publish({
    teamId: job.teamId,
    event: 'import:progress',
    payload: {
      jobId: job.id,
      kind: (IMPORT_KINDS as readonly string[]).includes(job.kind)
        ? (job.kind as ImportKind)
        : 'song',
      status,
      error,
    },
  });
}

export async function importFailed(
  ctx: Ctx,
  job: Pick<ImportJob, 'id' | 'teamId' | 'kind'>,
  err: unknown,
  fallback: string,
): Promise<void> {
  log.error(`import ${job.id} failed:`, err);
  await importProgress(ctx, job, 'failed', userMessage(err, fallback));
}

export async function exportProgress(
  ctx: Ctx,
  job: Pick<ExportJob, 'id' | 'teamId'>,
  status: ExportStatus,
  data: { error?: string | null; fileKey?: string; fileName?: string } = {},
): Promise<void> {
  await ctx.prisma.exportJob.update({ where: { id: job.id }, data: { status, ...data } });
  await ctx.publish({
    teamId: job.teamId,
    event: 'export:progress',
    payload: { jobId: job.id, status, error: data.error ?? null },
  });
}

export type ExportTarget = { kind: 'setlist' | 'song'; id: string };

export function exportTarget(job: Pick<ExportJob, 'target'>): ExportTarget {
  const target = job.target as { setlistId?: string; songId?: string };
  if (target.setlistId) return { kind: 'setlist', id: target.setlistId };
  if (target.songId) return { kind: 'song', id: target.songId };
  throw new Error('Некоректна ціль експорту');
}

/** Токен друку, чинний 10 хв: ним worker отримує деку, а сторінка /print — дані. */
export function printToken(ctx: Ctx, teamId: string, target: ExportTarget): string {
  return signToken(
    ctx.env.AUTH_SECRET,
    {
      t: 'print',
      teamId,
      ...(target.kind === 'setlist' ? { setlistId: target.id } : { songId: target.id }),
    },
    600,
  );
}

export async function fetchDeck(ctx: Ctx, token: string): Promise<LiveDeck> {
  const res = await fetch(
    `${ctx.env.API_INTERNAL}/api/v1/print/deck?token=${encodeURIComponent(token)}`,
  );
  if (!res.ok) throw new Error(`Не вдалося отримати деку: ${res.status}`);
  return LiveDeckZ.parse(await res.json());
}

/** Безпечна назва файлу для завантаження. */
export function downloadName(name: string, ext: string): string {
  const base = name
    // eslint-disable-next-line no-control-regex -- прибираємо керівні символи з назви файлу
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${base || 'slides'}.${ext}`;
}
