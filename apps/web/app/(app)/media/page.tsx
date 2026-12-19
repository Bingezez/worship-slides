'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Image as ImageIcon, Moon, Trash2, Upload, Wand2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Media } from '@ws/shared';
import { BackgroundGenerator } from '@/components/media/BackgroundGenerator';
import { AUDIO_ACCEPT, AudioRow, usePreview } from '@/components/audio/AudioPicker';
import { YoutubeImport } from '@/components/audio/YoutubeImport';
import { useVideoImport, VideoImport } from '@/components/media/VideoImport';
import { MEDIA_ACCEPT, MediaThumb, useMediaUpload } from '@/components/media/MediaPicker';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  PageHeader,
  PageLoading,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import { keys, useMe, useMedia } from '@/lib/queries';
import { toast } from '@/lib/toast';
import { cn, formatBytes } from '@/lib/utils';

export default function MediaPage() {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const editable = canEdit(me?.role);
  const media = useMedia();
  const { upload, uploading } = useMediaUpload();
  const input = useRef<HTMLInputElement>(null);
  const [toDelete, setToDelete] = useState<Media | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api.del(`/media/${toDelete.id}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.media }),
        queryClient.invalidateQueries({ queryKey: keys.themes }),
      ]);
      setToDelete(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const loop = useVideoImport();
  const makeLoop = (id: string) =>
    loop.run({ mediaId: id, dark: true }).catch((err) => toast.error(errorMessage(err)));
  const preview = usePreview();
  const tracks = (media.data ?? []).filter((m) => m.type === 'AUDIO');
  const pictures = (media.data ?? []).filter((m) => m.type !== 'AUDIO');
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const uploadButton = editable && (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => setGeneratorOpen(true)} title="Фон, заставка або QR-код без фото">
        <Wand2 className="size-4" /> Згенерувати
      </Button>
      <Button variant="primary" onClick={() => input.current?.click()} loading={uploading > 0}>
        {uploading === 0 && <Upload className="size-4" />}
        {uploading > 0 ? `Завантажую (${uploading})…` : 'Завантажити'}
      </Button>
    </div>
  );

  return (
    <div
      onDragOver={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files.length > 0) void upload(e.dataTransfer.files);
      }}
      className={cn(
        'rounded-2xl',
        dragOver && 'outline-2 outline-offset-8 outline-accent outline-dashed',
      )}
    >
      <PageHeader
        title="Медіа"
        subtitle="Фото до 20 МБ (JPG, PNG, WebP), відео (MP4, WebM) і музика (MP3, M4A, WAV, OGG) до 200 МБ. Файли можна перетягнути сюди."
        actions={uploadButton}
      />
      <input
        ref={input}
        type="file"
        multiple
        accept={`${MEDIA_ACCEPT},${AUDIO_ACCEPT}`}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void upload(e.target.files).then(() => (e.target.value = ''));
        }}
      />

      {editable && (
        <>
          <VideoImport />
          <YoutubeImport />
        </>
      )}
      {media.error ? (
        <ErrorNote>{errorMessage(media.error)}</ErrorNote>
      ) : !media.data ? (
        <PageLoading />
      ) : media.data.length === 0 ? (
        <EmptyState
          icon={<ImageIcon />}
          title="Медіатека порожня"
          text="Завантажте фото чи відео для фонів і музику для програми."
          action={uploadButton}
        />
      ) : (
        <>
          {tracks.length > 0 && (
            <section className="mb-6" aria-label="Музика">
              <h2 className="mb-2 font-semibold">Музика</h2>
              <div className="rounded-xl border border-line bg-surface">
                {tracks.map((m) => (
                  <AudioRow
                    key={m.id}
                    media={m}
                    editable={editable}
                    playing={preview.playingId === m.id}
                    onToggle={() => preview.toggle(m)}
                  >
                    {editable && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="size-8 shrink-0 px-0 hover:text-danger"
                        onClick={() => setToDelete(m)}
                        aria-label={`Видалити «${m.name}»`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </AudioRow>
                ))}
              </div>
              {pictures.length > 0 && <h2 className="mt-6 font-semibold">Фото й відео</h2>}
            </section>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {pictures.map((m) => (
              <figure
                key={m.id}
                className="group overflow-hidden rounded-xl border border-line bg-surface"
              >
                <MediaThumb media={m} />
                <figcaption className="flex items-center gap-2 px-2.5 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{m.name}</div>
                    <div className="text-xs text-ink-mute">
                      {m.width && m.height ? `${m.width}×${m.height} · ` : ''}
                      {formatBytes(m.size)}
                    </div>
                  </div>
                  {editable && m.type === 'VIDEO' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-8 shrink-0 px-0"
                      disabled={loop.busy}
                      onClick={() => void makeLoop(m.id)}
                      title="Зробити темну копію з плавним повтором"
                      aria-label={`Темний цикл із «${m.name}»`}
                    >
                      <Moon className="size-4" />
                    </Button>
                  )}
                  {editable && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-8 shrink-0 px-0 hover:text-danger"
                      onClick={() => setToDelete(m)}
                      aria-label={`Видалити «${m.name}»`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}

      <BackgroundGenerator open={generatorOpen} onOpenChange={setGeneratorOpen} />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Видалити «${toDelete?.name ?? ''}»?`}
        text={
          toDelete?.type === 'AUDIO'
            ? 'У програмах із цим треком музики більше не буде.'
            : 'Теми, що використовують цей фон, залишаться без нього.'
        }
        onConfirm={remove}
        loading={deleting}
      />
    </div>
  );
}
