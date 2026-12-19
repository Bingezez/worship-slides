'use client';

/** Підказки пункту для екрана співаків: текст (акорди, хто заспівує) і картинка з нотами. */
import { ImagePlus, Mic2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { StageNotes } from '@ws/shared';
import { MediaPicker } from '@/components/media/MediaPicker';
import { Badge, Button, Textarea } from '@/components/ui';
import { useMedia } from '@/lib/queries';

type Props = {
  value: StageNotes | null;
  onChange: (value: StageNotes | null) => void;
  disabled?: boolean;
};

export function StageNotesEditor({ value, onChange, disabled }: Props) {
  const filled = Boolean(value?.notes.trim() || value?.mediaId);
  const [open, setOpen] = useState(filled);
  const [picker, setPicker] = useState(false);
  const media = useMedia();
  const image = media.data?.find((m) => m.id === value?.mediaId) ?? null;
  const set = (patch: Partial<StageNotes>) => {
    const next = { notes: value?.notes ?? '', mediaId: value?.mediaId ?? null, ...patch };
    onChange(next.notes.trim() || next.mediaId ? next : null);
  };

  return (
    <div className="rounded-lg border border-line bg-raised/40">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
      >
        <Mic2 className="size-4 text-ink-mute" aria-hidden />
        <span className="flex-1">Для співаків: ноти й підказки</span>
        {filled && <Badge tone="accent">є</Badge>}
        <span className="text-xs text-accent">{open ? 'Згорнути' : 'Відкрити'}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-line p-3">
          <Textarea
            value={value?.notes ?? ''}
            maxLength={4000}
            rows={Math.max(3, (value?.notes ?? '').split('\n').length)}
            onChange={(e) => set({ notes: e.target.value })}
            placeholder={'Акорди, тональність, хто заспівує, повтори…\nAm  F  C  G'}
            className="resize-none font-mono"
            disabled={disabled}
            aria-label="Підказки для співаків"
          />
          <div className="flex flex-wrap items-center gap-2">
            {image && (
              <img
                src={image.thumbUrl ?? image.url}
                alt="Ноти"
                className="h-12 rounded border border-line bg-white object-contain"
              />
            )}
            {!disabled && (
              <Button size="sm" onClick={() => setPicker(true)}>
                <ImagePlus className="size-4" />{' '}
                {value?.mediaId ? 'Змінити ноти' : 'Картинка з нотами'}
              </Button>
            )}
            {!disabled && value?.mediaId && (
              <Button
                size="sm"
                variant="ghost"
                className="hover:text-danger"
                onClick={() => set({ mediaId: null })}
              >
                <Trash2 className="size-4" /> Прибрати ноти
              </Button>
            )}
          </div>
          <p className="text-xs text-ink-mute">
            Це видно лише на екрані для співаків. Глядачі цього не бачать.
          </p>
        </div>
      )}
      <MediaPicker
        open={picker}
        onOpenChange={setPicker}
        imagesOnly
        title="Картинка з нотами"
        clearLabel="Скасувати"
        onPick={(m) => m && set({ mediaId: m.id })}
      />
    </div>
  );
}
