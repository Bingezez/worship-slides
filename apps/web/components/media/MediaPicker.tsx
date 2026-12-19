'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Film, ImageOff, Upload, Wand2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Media } from '@ws/shared';
import { Button, Dialog, Input, Spinner } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { keys, useMedia } from '@/lib/queries';
import { toast } from '@/lib/toast';
import { uploadMedia } from '@/lib/upload';
import { cn } from '@/lib/utils';
import { BackgroundGenerator } from './BackgroundGenerator';
import { VideoImport } from './VideoImport';

export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,video/webm';

export function MediaThumb({ media, className }: { media: Media; className?: string }) {
  // Наведення миші оживляє відео: видно рух ще до вибору.
  const [hover, setHover] = useState(false);
  const src = media.thumbUrl ?? (media.type === 'IMAGE' ? media.url : null);
  return (
    <div
      className={cn('relative aspect-video overflow-hidden bg-black', className)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {src ? (
        <img src={src} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center text-ink-mute">
          <ImageOff className="size-6" aria-hidden />
        </div>
      )}
      {media.type === 'VIDEO' && hover && (
        <video
          src={media.url}
          autoPlay
          muted
          loop
          playsInline
          className="absolute inset-0 size-full object-cover"
        />
      )}
      {media.type === 'VIDEO' && (
        <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
          <Film className="size-3" aria-hidden /> відео
        </span>
      )}
    </div>
  );
}

/** Завантаження кількох файлів у бібліотеку фонів. */
export function useMediaUpload() {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(0);

  async function upload(
    files: FileList | File[],
    extra: { isLogo?: boolean } = {},
  ): Promise<Media[]> {
    const list = [...files];
    setUploading(list.length);
    const done: Media[] = [];
    for (const file of list) {
      try {
        done.push(await uploadMedia(file, extra));
      } catch (err) {
        toast.error(`${file.name}: ${errorMessage(err)}`);
      }
      setUploading((n) => n - 1);
    }
    setUploading(0);
    await queryClient.invalidateQueries({ queryKey: keys.media });
    return done;
  }

  return { upload, uploading };
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (media: Media | null) => void;
  /** Лише зображення (для логотипа). */
  imagesOnly?: boolean;
  /** Лише відео (елемент служіння). */
  videosOnly?: boolean;
  title?: string;
  /** Підпис кнопки «нічого не вибирати». */
  clearLabel?: string;
};

export function MediaPicker({
  open,
  onOpenChange,
  onPick,
  imagesOnly,
  videosOnly,
  title = 'Вибрати фон',
  clearLabel = 'Без фону',
}: Props) {
  const media = useMedia();
  const { upload, uploading } = useMediaUpload();
  const input = useRef<HTMLInputElement>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'ALL' | 'VIDEO' | 'IMAGE'>('ALL');
  const items = (media.data ?? [])
    .filter(
      (m) =>
        (only === 'ALL' || m.type === only) &&
        m.name.toLowerCase().includes(q.trim().toLowerCase()),
    )
    .filter(
      (m) =>
        m.type !== 'AUDIO' &&
        (!imagesOnly || m.type === 'IMAGE') &&
        (!videosOnly || m.type === 'VIDEO'),
    );

  const pick = (value: Media | null) => {
    onPick(value);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} wide>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button onClick={() => input.current?.click()} loading={uploading > 0}>
          {uploading === 0 && <Upload className="size-4" />}
          {uploading > 0 ? `Завантажую (${uploading})…` : 'Завантажити'}
        </Button>
        {!videosOnly && (
          <Button onClick={() => setGeneratorOpen(true)} title="Фон, заставка або QR-код без фото">
            <Wand2 className="size-4" /> Згенерувати
          </Button>
        )}
        {!videosOnly && (
          <Button variant="ghost" onClick={() => pick(null)}>
            {clearLabel}
          </Button>
        )}
        <input
          ref={input}
          type="file"
          multiple
          accept={
            imagesOnly
              ? 'image/jpeg,image/png,image/webp'
              : videosOnly
                ? 'video/mp4,video/webm'
                : MEDIA_ACCEPT
          }
          className="hidden"
          onChange={async (e) => {
            if (!e.target.files?.length) return;
            const added = await upload(e.target.files);
            e.target.value = '';
            if (added.length === 1) pick(added[0]!);
          }}
        />
      </div>
      {!imagesOnly && <VideoImport onDone={pick} />}
      <div className="mb-3 flex flex-wrap gap-2">
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Знайти за назвою"
          aria-label="Пошук у медіатеці"
          className="min-w-40 flex-1"
        />
        {!imagesOnly &&
          !videosOnly &&
          (
            [
              ['ALL', 'Усі'],
              ['VIDEO', 'Відео'],
              ['IMAGE', 'Фото'],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              aria-pressed={only === value}
              variant={only === value ? 'primary' : 'secondary'}
              onClick={() => setOnly(value)}
            >
              {label}
            </Button>
          ))}
      </div>
      {!media.data ? (
        <div className="flex justify-center p-8">
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-mute">
          {q ? 'Нічого не знайдено.' : 'Тут поки порожньо. Завантажте перший файл.'}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => pick(m)}
              className="overflow-hidden rounded-lg border border-line text-left hover:border-accent"
            >
              <MediaThumb media={m} />
              <div className="truncate px-2 py-1.5 text-xs text-ink-mute">{m.name}</div>
            </button>
          ))}
        </div>
      )}
      {!videosOnly && (
        <BackgroundGenerator
          open={generatorOpen}
          onOpenChange={setGeneratorOpen}
          onSaved={(saved) => pick(saved)}
        />
      )}
    </Dialog>
  );
}
