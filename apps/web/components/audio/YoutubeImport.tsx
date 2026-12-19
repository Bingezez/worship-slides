'use client';

/** Аудіо за посиланнями YouTube і Spotify → медіатека. Можна вставити кілька посилань одразу. */
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import {
  AudioResultZ,
  ImportJobZ,
  JobIdZ,
  MediaZ,
  youtubeId,
  type Media,
  type YoutubeInfo,
} from '@ws/shared';
import { fetchYoutubeInfo } from '@/components/media/YoutubeLinkDialog';
import { Button, ErrorNote, Textarea } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { audioLinks } from '@/lib/program-text';
import { keys } from '@/lib/queries';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Row = { url: string; state: 'wait' | 'done' | 'failed'; text: string };

type Props = {
  onDone?: (media: Media) => void;
  /** Є — показується кнопка «грати з YouTube без скачування». */
  onStream?: (info: YoutubeInfo) => void;
};

export function YoutubeImport({ onDone, onStream }: Props) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const busy = rows.some((r) => r.state === 'wait');

  const set = (url: string, patch: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.url === url ? { ...r, ...patch } : r)));

  async function one(url: string): Promise<Media | null> {
    try {
      const { jobId } = await api.post('/import/audio', { url }, JobIdZ);
      for (;;) {
        await sleep(1500);
        const job = await api.get(`/import/jobs/${jobId}`, ImportJobZ);
        if (job.status === 'failed') throw new Error(job.error ?? 'Не вдалося завантажити аудіо');
        if (job.status !== 'done') continue;
        const { mediaId } = AudioResultZ.parse(job.result);
        await queryClient.invalidateQueries({ queryKey: keys.media });
        const media = (await api.get('/media', z.array(MediaZ))).find((m) => m.id === mediaId);
        set(url, { state: 'done', text: media?.name ?? 'Готово' });
        return media ?? null;
      }
    } catch (err) {
      set(url, { state: 'failed', text: errorMessage(err) });
      return null;
    }
  }

  const [streaming, setStreaming] = useState(false);
  /** Без скачування: беремо лише назву, музика гратиме прямо з YouTube. */
  async function stream() {
    setError(null);
    const link = text.split(/\s+/).find((word) => youtubeId(word));
    if (!link) return setError('Для показу без скачування потрібне посилання саме на YouTube.');
    setStreaming(true);
    try {
      const info = await fetchYoutubeInfo(link);
      setText('');
      onStream?.(info);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStreaming(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setError(null);
    const { links, bad } = audioLinks(text);
    if (links.length === 0)
      return setError('Вставте посилання на YouTube або на пісню в Spotify (не плейлист).');
    if (bad.length > 0)
      setError(`Пропущено: ${bad.join(', ')}. Підходять YouTube і пісні Spotify.`);
    setText('');
    setRows((all) => [
      ...links.map((url): Row => ({ url, state: 'wait', text: 'Завантажую…' })),
      ...all.filter((r) => !links.includes(r.url)),
    ]);
    // По черзі: так сервер не перевантажується, а файли з’являються один за одним.
    let last: Media | null = null;
    for (const url of links) last = (await one(url)) ?? last;
    if (links.length === 1 && last) onDone?.(last);
  }

  return (
    <div className="mb-3 space-y-2">
      <form onSubmit={submit} className="flex flex-wrap items-start gap-2">
        <Textarea
          value={text}
          rows={Math.min(5, Math.max(1, text.split('\n').length))}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Посилання на YouTube або Spotify — можна кілька, кожне з нового рядка"
          aria-label="Посилання на YouTube"
          className="min-w-52 flex-1 resize-none"
        />
        <div className="flex flex-col gap-2">
          {onStream && (
            <Button
              variant="primary"
              loading={streaming}
              disabled={!text.trim()}
              onClick={stream}
              title="Нічого не скачується: музика йде прямо з YouTube"
            >
              Грати з YouTube
            </Button>
          )}
          <Button type="submit" disabled={!text.trim()} title="Скачати файл у медіатеку">
            {onStream ? 'Скачати в медіатеку' : 'Взяти аудіо'}
          </Button>
        </div>
      </form>
      {error && <ErrorNote>{error}</ErrorNote>}
      {rows.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label="Завантаження аудіо">
          {rows.map((r) => (
            <li key={r.url} className="flex items-center gap-2">
              {r.state === 'wait' ? (
                <Loader2 className="size-4 shrink-0 animate-spin text-ink-mute" aria-hidden />
              ) : r.state === 'done' ? (
                <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden />
              ) : (
                <XCircle className="size-4 shrink-0 text-danger" aria-hidden />
              )}
              <span className={r.state === 'failed' ? 'text-danger' : 'text-ink-soft'}>
                {r.text}
              </span>
              <span className="truncate text-xs text-ink-mute">{r.url}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-ink-mute">
        {busy
          ? 'Можна закрити це вікно — завантаження триває, файли з’являться в «Медіа».'
          : onStream
            ? '«Грати з YouTube» — без скачування (потрібен інтернет, можлива реклама). «Скачати» — файл у медіатеку, працює без інтернету.'
            : 'Spotify не віддає файли: беремо назву й виконавця і шукаємо пісню на YouTube — перевірте, що знайшлось. Беріть лише те, на що маєте дозвіл.'}
      </p>
    </div>
  );
}
