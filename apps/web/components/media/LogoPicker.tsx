'use client';

/** Збережені логотипи: вибрати, завантажити, назвати, додати з медіатеки, прибрати з набору. */
import { useQueryClient } from '@tanstack/react-query';
import { Images, Pencil, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { MediaZ, type Media } from '@ws/shared';
import { Button, Dialog, Input, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, useMedia } from '@/lib/queries';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { MediaPicker, useMediaUpload } from './MediaPicker';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null — без власного логотипа. */
  onPick: (media: Media | null) => void;
  selectedId?: string | null;
  clearLabel?: string;
};

export function LogoPicker({
  open,
  onOpenChange,
  onPick,
  selectedId,
  clearLabel = 'Без логотипа',
}: Props) {
  const queryClient = useQueryClient();
  const media = useMedia();
  const { upload, uploading } = useMediaUpload();
  const input = useRef<HTMLInputElement>(null);
  const [library, setLibrary] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const logos = (media.data ?? []).filter((m) => m.type === 'IMAGE' && m.isLogo);

  async function patch(id: string, data: { isLogo?: boolean; name?: string }) {
    try {
      const saved = await api.patch(`/media/${id}`, data, MediaZ);
      await queryClient.invalidateQueries({ queryKey: keys.media });
      return saved;
    } catch (err) {
      toast.error(errorMessage(err));
      return null;
    }
  }
  const pick = (value: Media | null) => {
    onPick(value);
    onOpenChange(false);
  };
  async function rename() {
    const name = renaming?.name.trim();
    if (renaming && name) await patch(renaming.id, { name });
    setRenaming(null);
  }

  return (
    <>
      <Dialog
        open={open && !library}
        onOpenChange={onOpenChange}
        title="Логотипи"
        description="Натисніть на логотип, щоб вибрати його. Додані логотипи зберігаються тут."
        wide
      >
        <div className="mb-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => input.current?.click()} loading={uploading > 0}>
            {uploading === 0 && <Upload className="size-4" />}
            {uploading > 0 ? 'Завантажую…' : 'Завантажити логотип'}
          </Button>
          <Button onClick={() => setLibrary(true)}>
            <Images className="size-4" /> З медіатеки
          </Button>
          <Button variant="ghost" onClick={() => pick(null)}>
            {clearLabel}
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={async (e) => {
              if (!e.target.files?.length) return;
              const files = [...e.target.files];
              e.target.value = '';
              const added = await upload(files, { isLogo: true });
              if (added.length === 1) pick(added[0]!);
            }}
          />
        </div>
        {!media.data ? (
          <div className="flex justify-center p-8">
            <Spinner />
          </div>
        ) : logos.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-mute">
            Збережених логотипів ще немає. Завантажте перший.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {logos.map((m) => (
              <div
                key={m.id}
                className={cn(
                  'overflow-hidden rounded-lg border',
                  m.id === selectedId ? 'border-accent' : 'border-line',
                )}
              >
                <button
                  type="button"
                  onClick={() => pick(m)}
                  aria-label={`Вибрати логотип «${m.name}»`}
                  aria-pressed={m.id === selectedId}
                  className="flex h-24 w-full items-center justify-center bg-black p-2 hover:opacity-80"
                >
                  <img src={m.url} alt="" className="max-h-full max-w-full object-contain" />
                </button>
                <div className="flex items-center gap-1 px-1.5 py-1">
                  {renaming?.id === m.id ? (
                    <Input
                      value={renaming.name}
                      autoFocus
                      maxLength={200}
                      className="h-7 px-1.5 text-xs"
                      onChange={(e) => setRenaming({ id: m.id, name: e.target.value })}
                      onBlur={() => void rename()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setRenaming(null);
                        }
                      }}
                      aria-label="Назва логотипа"
                    />
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-xs text-ink-mute">
                        {m.name}
                      </span>
                      <button
                        type="button"
                        className="rounded p-1 text-ink-mute hover:text-ink"
                        onClick={() => setRenaming({ id: m.id, name: m.name })}
                        aria-label={`Перейменувати логотип «${m.name}»`}
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        className="rounded p-1 text-ink-mute hover:text-danger"
                        onClick={() => void patch(m.id, { isLogo: false })}
                        title="Прибрати з набору (файл лишиться в медіатеці)"
                        aria-label={`Прибрати з набору «${m.name}»`}
                      >
                        <X className="size-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Dialog>
      <MediaPicker
        open={open && library}
        onOpenChange={setLibrary}
        imagesOnly
        title="Додати логотип з медіатеки"
        clearLabel="Назад"
        onPick={(m) => {
          if (m) void patch(m.id, { isLogo: true }).then((saved) => saved && pick(saved));
        }}
      />
    </>
  );
}
