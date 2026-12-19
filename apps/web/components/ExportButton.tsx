'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import { Download, FileText, Presentation } from 'lucide-react';
import { useState } from 'react';
import { ExportJobZ, JobIdZ, type ExportFormat } from '@ws/shared';
import { Button } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const POLL_MS = 1000;
const TIMEOUT_MS = 3 * 60 * 1000;

/** Експорт у PPTX / PDF: завдання в черзі → опитування статусу → завантаження файлу. */
export function ExportButton({ kind, id }: { kind: 'setlist' | 'song'; id: string }) {
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  async function run(format: ExportFormat) {
    setBusy(format);
    try {
      const { jobId } = await api.post(`/export/${kind}/${id}`, { format }, JobIdZ);
      const deadline = Date.now() + TIMEOUT_MS;
      for (;;) {
        await sleep(POLL_MS);
        const job = await api.get(`/export/jobs/${jobId}`, ExportJobZ);
        if (job.status === 'done' && job.downloadUrl) {
          window.location.assign(job.downloadUrl);
          toast.success(`Файл «${job.fileName}» готовий`);
          return;
        }
        if (job.status === 'failed') throw new Error(job.error ?? 'Не вдалося створити файл');
        if (Date.now() > deadline) throw new Error('Експорт триває надто довго. Спробуйте ще раз.');
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const item =
    'flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-line';
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <Button loading={busy !== null}>
          {busy === null && <Download className="size-4" />}
          {busy ? `Готую ${busy.toUpperCase()}…` : 'Експорт'}
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={6}
          className="z-50 w-64 rounded-xl border border-line bg-raised p-1.5 shadow-2xl"
        >
          <Menu.Item className={item} onSelect={() => void run('pptx')}>
            <Presentation className="size-4" aria-hidden />
            <div>
              <div>PowerPoint (.pptx)</div>
              <div className="text-xs text-ink-mute">
                Можна редагувати; шрифт теми має бути на ПК
              </div>
            </div>
          </Menu.Item>
          <Menu.Item className={item} onSelect={() => void run('pdf')}>
            <FileText className="size-4" aria-hidden />
            <div>
              <div>PDF</div>
              <div className="text-xs text-ink-mute">Вигляд точно як на проекторі</div>
            </div>
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
