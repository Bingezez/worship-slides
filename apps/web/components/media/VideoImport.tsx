'use client';

/** Фонове відео за посиланням: сторінка Mixkit або пряма адреса файлу. */
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { ImportJobZ, JobIdZ, MediaZ, VideoResultZ, type Media } from '@ws/shared';
import { Button, ErrorNote, Input, Switch } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { keys } from '@/lib/queries';
import { toast } from '@/lib/toast';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type VideoSource = { url?: string; mediaId?: string; dark: boolean };

/** Ставить завдання, чекає й повертає готове відео. */
export function useVideoImport() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function run(source: VideoSource): Promise<Media> {
    setBusy(true);
    try {
      const { jobId } = await api.post('/import/video', source, JobIdZ);
      for (;;) {
        await sleep(1500);
        const job = await api.get(`/import/jobs/${jobId}`, ImportJobZ);
        if (job.status === 'failed') throw new Error(job.error ?? 'Не вдалося додати відео');
        if (job.status !== 'done') continue;
        const { mediaId } = VideoResultZ.parse(job.result);
        await queryClient.invalidateQueries({ queryKey: keys.media });
        const media = (await api.get('/media', z.array(MediaZ))).find((m) => m.id === mediaId);
        if (!media) throw new Error('Відео не знайдено');
        toast.success(`Додано: ${media.name}`);
        return media;
      }
    } finally {
      setBusy(false);
    }
  }
  return { run, busy };
}

export function VideoImport({ onDone }: { onDone?: (media: Media) => void }) {
  const [url, setUrl] = useState('');
  const [dark, setDark] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, busy } = useVideoImport();

  async function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setError(null);
    try {
      const media = await run({ url: url.trim(), dark });
      setUrl('');
      onDone?.(media);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Посилання на відео: mixkit.co або файл .mp4"
          aria-label="Посилання на фонове відео"
          className="min-w-52 flex-1"
        />
        <Switch checked={dark} onChange={setDark} label="Зробити темнішим" />
        <Button type="submit" loading={busy} disabled={!url.trim()}>
          {busy ? 'Готую фон…' : 'Додати відео'}
        </Button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <p className="text-xs text-ink-mute">
        Звук буде прибрано, а повтор стане плавним. Вільні відео:{' '}
        <a
          href="https://mixkit.co/free-stock-video/dark/"
          target="_blank"
          rel="noreferrer"
          className="text-accent hover:underline"
        >
          відкрити Mixkit
        </a>
      </p>
    </form>
  );
}
