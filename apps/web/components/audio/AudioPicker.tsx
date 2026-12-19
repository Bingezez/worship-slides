'use client';

/** Вибір треку з медіатеки: прослухати, вибрати, завантажити новий (кнопкою або перетягнути). */
import { Music2, Pause, Pencil, Play, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MediaZ, type Media, type YoutubeInfo } from '@ws/shared';
import { YoutubeImport } from './YoutubeImport';
import { formatTime } from '@/components/control/VideoControls';
import { useMediaUpload } from '@/components/media/MediaPicker';
import { Button, Dialog, Input, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, useMedia } from '@/lib/queries';
import { toast } from '@/lib/toast';
import { cn, formatBytes } from '@/lib/utils';

export const AUDIO_ACCEPT = '.mp3,.m4a,.wav,.ogg';
export const isAudioFile = (file: File) => /\.(mp3|m4a|wav|ogg)$/i.test(file.name);

/** Рядок треку: прослуховування й перейменування. */
export function AudioRow({
  media,
  playing,
  onToggle,
  children,
  editable = true,
}: {
  media: Media;
  playing: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
  editable?: boolean;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState<string | null>(null);

  async function rename() {
    const next = name?.trim();
    setName(null);
    if (!next || next === media.name) return;
    try {
      await api.patch(`/media/${media.id}`, { name: next }, MediaZ);
      await queryClient.invalidateQueries({ queryKey: keys.media });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full border',
          playing ? 'border-accent text-accent' : 'border-line text-ink-soft hover:text-ink',
        )}
        aria-label={playing ? `Зупинити «${media.name}»` : `Прослухати «${media.name}»`}
      >
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </button>
      <div className="min-w-0 flex-1">
        {name !== null ? (
          <Input
            value={name}
            autoFocus
            className="h-8"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                e.stopPropagation();
                setName(null);
              }
            }}
            aria-label="Назва треку"
          />
        ) : (
          <div className="truncate text-sm">{media.name}</div>
        )}
        <div className="text-xs text-ink-mute">
          {media.duration ? `${formatTime(media.duration)} · ` : ''}
          {formatBytes(media.size)}
        </div>
      </div>
      {editable && (
        <Button
          size="sm"
          variant="ghost"
          className="size-8 px-0"
          onClick={() => setName(media.name)}
          aria-label={`Перейменувати «${media.name}»`}
        >
          <Pencil className="size-4" />
        </Button>
      )}
      {children}
    </div>
  );
}

/** Прослуховування одного треку за раз. */
export function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    setPlayingId(null);
  };
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = (media: Media) => {
    const same = playingId === media.id;
    stop();
    if (same) return;
    const el = new Audio(media.url);
    el.onended = () => setPlayingId(null);
    audio.current = el;
    setPlayingId(media.id);
    el.play().catch(() => {
      setPlayingId(null);
      toast.error('Не вдалося відтворити файл');
    });
  };
  return { playingId, toggle, stop };
}

export function AudioPicker({
  open,
  onOpenChange,
  onPick,
  onPickYoutube,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (media: Media) => void;
  /** Музика прямо з YouTube, без скачування. */
  onPickYoutube?: (info: YoutubeInfo) => void;
}) {
  const media = useMedia();
  const { upload, uploading } = useMediaUpload();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const preview = usePreview();
  const tracks = (media.data ?? []).filter(
    (m) => m.type === 'AUDIO' && m.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const close = (value: boolean) => {
    if (!value) preview.stop();
    onOpenChange(value);
  };
  const pick = (m: Media) => {
    onPick(m);
    close(false);
  };
  async function add(files: FileList | File[]) {
    const added = await upload([...files].filter(isAudioFile));
    if (added.length === 1) pick(added[0]!);
  }

  return (
    <Dialog open={open} onOpenChange={close} title="Вибрати музику" wide>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void add(e.dataTransfer.files);
        }}
      >
        <div className="mb-3 flex gap-2">
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Знайти трек"
            aria-label="Пошук треку"
          />
          <Button variant="primary" onClick={() => input.current?.click()} loading={uploading > 0}>
            {uploading === 0 && <Upload className="size-4" />}
            {uploading > 0 ? 'Завантажую…' : 'Завантажити'}
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            accept={AUDIO_ACCEPT}
            className="hidden"
            data-testid="audio-file"
            onChange={(e) => {
              if (e.target.files?.length) void add(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
        <YoutubeImport
          onDone={pick}
          onStream={
            onPickYoutube &&
            ((info) => {
              onPickYoutube(info);
              close(false);
            })
          }
        />
        {!media.data ? (
          <div className="flex justify-center p-8">
            <Spinner />
          </div>
        ) : tracks.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-mute">
            <Music2 className="mx-auto mb-2 size-8" aria-hidden />
            {q ? 'Нічого не знайдено.' : 'Перетягніть сюди MP3, M4A, WAV або OGG (до 200 МБ).'}
          </p>
        ) : (
          <div className="rounded-lg border border-line">
            {tracks.map((m) => (
              <AudioRow
                key={m.id}
                media={m}
                playing={preview.playingId === m.id}
                onToggle={() => preview.toggle(m)}
              >
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => pick(m)}
                  aria-label={`Вибрати «${m.name}»`}
                >
                  Вибрати
                </Button>
              </AudioRow>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
