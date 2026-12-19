'use client';

/** Відео з YouTube без скачування: вставити посилання → отримати назву. */
import { useState, type FormEvent } from 'react';
import { YoutubeInfoZ, type YoutubeInfo } from '@ws/shared';
import { Button, Dialog, ErrorNote, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export function fetchYoutubeInfo(url: string): Promise<YoutubeInfo> {
  return api.get(`/media/youtube?url=${encodeURIComponent(url.trim())}`, YoutubeInfoZ);
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (info: YoutubeInfo) => void;
};

export function YoutubeLinkDialog({ open, onOpenChange, onPick }: Props) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      onPick(await fetchYoutubeInfo(url));
      setUrl('');
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Відео з YouTube"
      description="Відео грає прямо з YouTube: нічого не скачується й не займає місце."
    >
      <form onSubmit={submit} className="space-y-3">
        <Input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=…"
          aria-label="Посилання на відео YouTube"
          autoFocus
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        <p className="text-xs text-ink-mute">
          Потрібен інтернет під час показу. YouTube може показати рекламу перед відео — перевірте
          заздалегідь. Позначка часу в посиланні (t=90) стане початком.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!url.trim()}>
            Додати
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
