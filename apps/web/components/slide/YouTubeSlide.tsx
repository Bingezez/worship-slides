'use client';

/**
 * Відео YouTube на екрані без скачування. Керує ним пульт, як і звичайним відео:
 * пауза, перемотування, гучність, швидкість, повтор.
 */
import { useEffect, useRef, useState } from 'react';
import type { VideoPlayback, VideoProgress } from '@ws/shared';
import { createYouTubePlayer, isYouTubePlaying, YT_ENDED, type YouTubePlayer } from '@/lib/youtube';

type Props = {
  youtubeId: string;
  start: number;
  posterUrl: string | null;
  /** true — справжній екран; у прев'ю показується лише кадр. */
  live: boolean;
  playback: VideoPlayback;
  onProgress?: (progress: VideoProgress) => void;
};

export function YouTubeSlide({ youtubeId, start, posterUrl, live, playback, onProgress }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<YouTubePlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const state = useRef(-1);
  const blocked = useRef(false);
  const lastSeq = useRef<number | null>(null);
  const loop = useRef(playback.loop);
  loop.current = playback.loop;

  useEffect(() => {
    const container = box.current;
    if (!live || !container) return;
    let cancelled = false;
    let created: YouTubePlayer | null = null;
    createYouTubePlayer(container, youtubeId, start, {
      onReady: () => {
        if (cancelled) return;
        player.current = created;
        setReady(true);
      },
      onStateChange: (event) => {
        state.current = event.data;
        if (event.data === YT_ENDED && loop.current && created) {
          created.seekTo(start, true);
          created.playVideo();
        }
      },
      onError: () => setFailed(true),
    })
      .then((p) => {
        created = p;
        if (cancelled) p.destroy();
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      player.current = null;
      lastSeq.current = null;
      setReady(false);
      try {
        created?.destroy();
      } catch {
        // уже прибрано
      }
      container.replaceChildren();
    };
  }, [live, youtubeId, start]);

  // Гучність, швидкість, без звуку.
  useEffect(() => {
    const p = player.current;
    if (!ready || !p) return;
    p.setVolume(Math.round(playback.volume * 100));
    p.setPlaybackRate(playback.rate);
    if (playback.muted || blocked.current) p.mute();
    else p.unMute();
  }, [ready, playback.volume, playback.rate, playback.muted]);

  // Перемотування — коли пульт попросив; перший показ починається з позначки в посиланні.
  useEffect(() => {
    const p = player.current;
    if (!ready || !p) return;
    if (lastSeq.current !== playback.seq && playback.seekTo !== null) {
      const first = lastSeq.current === null;
      p.seekTo(first && playback.seekTo === 0 ? start : playback.seekTo, true);
    }
    lastSeq.current = playback.seq;
  }, [ready, playback.seq, playback.seekTo, start]);

  // Пуск / пауза. Якщо браузер не дає звук без кліку — граємо без звуку.
  useEffect(() => {
    const p = player.current;
    if (!ready || !p) return;
    if (!playback.playing) return p.pauseVideo();
    p.playVideo();
    const timer = setTimeout(() => {
      if (isYouTubePlaying(state.current) || !player.current) return;
      blocked.current = true;
      p.mute();
      p.playVideo();
    }, 2500);
    return () => clearTimeout(timer);
  }, [ready, playback.playing, playback.seq]);

  // Хід відтворення → пульт; після кліку по екрану повертаємо звук.
  useEffect(() => {
    if (!ready || !onProgress) return;
    const report = () => {
      const p = player.current;
      if (!p) return;
      onProgress({
        time: p.getCurrentTime() || 0,
        duration: p.getDuration() || 0,
        paused: !isYouTubePlaying(state.current),
        soundBlocked: blocked.current,
      });
    };
    const timer = setInterval(report, 250);
    const unblock = () => {
      if (!blocked.current) return;
      blocked.current = false;
      if (!playback.muted) player.current?.unMute();
    };
    window.addEventListener('pointerdown', unblock);
    window.addEventListener('keydown', unblock);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pointerdown', unblock);
      window.removeEventListener('keydown', unblock);
    };
  }, [ready, onProgress, playback.muted]);

  if (!live) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black">
        {posterUrl && (
          <img src={posterUrl} alt="" className="absolute inset-0 size-full object-contain" />
        )}
        <div className="relative flex h-40 items-center gap-6 rounded-full bg-black/70 px-12 text-6xl font-semibold text-white">
          <svg viewBox="0 0 24 24" className="size-20 fill-current" aria-hidden>
            <path d="M8 5v14l11-7z" />
          </svg>
          YouTube
        </div>
      </div>
    );
  }
  return (
    <div
      ref={box}
      data-testid="youtube-player"
      className="pointer-events-none absolute inset-0 bg-black [&>iframe]:absolute [&>iframe]:inset-0 [&>iframe]:size-full"
    >
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center text-5xl text-white/70">
          YouTube не відповідає. Перевірте інтернет.
        </div>
      )}
    </div>
  );
}
