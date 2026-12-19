'use client';

import { useParams } from 'next/navigation';
import { useMemo } from 'react';
import { ExportButton } from '@/components/ExportButton';
import { SongForm } from '@/components/song/SongForm';
import { ErrorNote, PageLoading } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { useSong } from '@/lib/queries';
import { fromSong } from '@/lib/song-editor';

export default function EditSongPage() {
  const { id } = useParams<{ id: string }>();
  const song = useSong(id);
  const initial = useMemo(() => (song.data ? fromSong(song.data) : null), [song.data]);

  if (song.error) return <ErrorNote>{errorMessage(song.error)}</ErrorNote>;
  if (!initial || !song.data) return <PageLoading />;
  return (
    <SongForm
      key={song.data.updatedAt}
      title={song.data.title}
      initial={initial}
      songId={id}
      extraActions={<ExportButton kind="song" id={id} />}
    />
  );
}
