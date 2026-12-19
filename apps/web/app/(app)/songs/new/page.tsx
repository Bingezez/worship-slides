'use client';

import { useState } from 'react';
import { SongForm } from '@/components/song/SongForm';
import { emptySong } from '@/lib/song-editor';

export default function NewSongPage() {
  const [initial] = useState(emptySong);
  return <SongForm title="Нова пісня" initial={initial} songId={null} />;
}
