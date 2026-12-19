'use client';

/** Музика на екрані: невидимий плеєр, що слухає стан показу. */
import { useEffect, useRef } from 'react';
import { currentSlide, type AudioProgress, type LiveDeck, type LiveState } from '@ws/shared';
import { AudioPlayer } from '@/lib/audio-player';

type Props = {
  roomCode: string;
  state: LiveState;
  deck: LiveDeck | null;
  onProgress: (progress: AudioProgress) => void;
};

export function DeckAudio({ roomCode, state, deck, onProgress }: Props) {
  const player = useRef<AudioPlayer | null>(null);
  const report = useRef(onProgress);
  report.current = onProgress;

  useEffect(() => {
    const instance = new AudioPlayer((p) => report.current(p), `ws:audio:${roomCode}`);
    player.current = instance;
    return () => {
      instance.destroy();
      player.current = null;
    };
  }, [roomCode]);

  const { audio } = state;
  const cue = deck?.items.find((i) => i.id === audio.itemId)?.audio ?? null;
  // Відео зі звуком важливіше: музика чекає, доки його показують.
  const hold =
    state.mode === 'SLIDE' &&
    currentSlide(state, deck)?.slide.kind === 'video' &&
    !state.video.muted;
  useEffect(() => {
    if (deck) player.current?.sync(audio, cue, hold);
  }, [audio, cue, hold, deck, roomCode]);
  return null;
}
