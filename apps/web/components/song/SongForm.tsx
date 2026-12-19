'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { SongCreateZ, SongZ } from '@ws/shared';
import { Button, ErrorNote, PageHeader, PageLoading } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, useMe, useThemes } from '@/lib/queries';
import { toPayload, type EditorSong } from '@/lib/song-editor';
import { toast } from '@/lib/toast';
import { SongEditor } from './SongEditor';

type Props = {
  title: string;
  initial: EditorSong;
  /** id наявної пісні (PATCH) або null для нової (POST). */
  songId: string | null;
  /** Блок над редактором: попередження імпорту тощо. */
  notice?: ReactNode;
  extraActions?: ReactNode;
  onCancel?: () => void;
};

/** Редактор пісні з кнопками збереження — спільний для створення, редагування та рев'ю імпорту. */
export function SongForm({ title, initial, songId, notice, extraActions, onCancel }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const themes = useThemes();
  const [song, setSong] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    const payload = toPayload(song);
    const checked = SongCreateZ.safeParse(payload);
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Перевірте дані пісні');
      return;
    }
    setSaving(true);
    try {
      if (songId) await api.patch(`/songs/${songId}`, payload, SongZ);
      else await api.post('/songs', payload, SongZ);
      await queryClient.invalidateQueries({ queryKey: keys.songsAll });
      if (songId) await queryClient.invalidateQueries({ queryKey: keys.song(songId) });
      toast.success('Пісню збережено');
      router.push('/songs');
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  if (!themes.data) return <PageLoading />;

  return (
    <>
      <PageHeader
        title={title}
        actions={
          <>
            {extraActions}
            <Button variant="ghost" onClick={onCancel ?? (() => router.push('/songs'))}>
              Скасувати
            </Button>
            <Button variant="primary" onClick={save} loading={saving}>
              Зберегти
            </Button>
          </>
        }
      />
      {error && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      {notice}
      <SongEditor
        value={song}
        onChange={setSong}
        themes={themes.data}
        defaultThemeId={me?.team.defaultThemeId ?? null}
      />
    </>
  );
}
