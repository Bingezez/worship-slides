'use client';

/** Музика на пульті: вибір треку, пуск/пауза, перемотування, гучність, плавна зупинка. */
import { Music2, Pause, Play, RotateCcw, Square, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AudioPatch, AudioPlayback, AudioProgress, LiveDeck } from '@ws/shared';
import { cn } from '@/lib/utils';
import { formatTime } from './VideoControls';

type Props = {
  deck: LiveDeck;
  playback: AudioPlayback;
  progress: AudioProgress | null;
  displayOnline: boolean;
  currentItemId: string | null;
  onChange: (patch: AudioPatch) => void;
};

/** Пуск/пауза; якщо трек не вибрано — музика поточного пункту або перша в програмі. */
export function togglePatch(
  deck: LiveDeck | null,
  playback: AudioPlayback,
  progress: AudioProgress | null,
  currentItemId: string | null,
): AudioPatch | null {
  const tracks = deck?.items.filter((i) => i.audio) ?? [];
  const active = tracks.find((i) => i.id === playback.itemId);
  if (!active) {
    const next = tracks.find((i) => i.id === currentItemId) ?? tracks[0];
    return next ? { itemId: next.id, playing: true } : null;
  }
  if (progress?.itemId === active.id && progress.ended)
    return { seekTo: active.audio!.start, playing: true };
  return { playing: !playback.playing };
}

const button =
  'flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-sm text-ink-soft transition-colors hover:border-line-strong hover:text-ink disabled:opacity-40';

export function AudioBar({
  deck,
  playback,
  progress,
  displayOnline,
  currentItemId,
  onChange,
}: Props) {
  const tracks = deck.items.filter((i) => i.audio);
  const active = tracks.find((i) => i.id === playback.itemId) ?? null;
  const own = active && progress?.itemId === active.id ? progress : null;
  const [scrub, setScrub] = useState<number | null>(null);
  useEffect(() => setScrub(null), [playback.seq]);
  if (tracks.length === 0) return null;

  const cue = active?.audio ?? null;
  const start = cue?.start ?? 0;
  const end = cue ? (cue.end ?? own?.duration ?? cue.duration ?? 0) : 0;
  const time = Math.min(Math.max(scrub ?? own?.time ?? start, start), end || start);
  const playing = playback.playing && !own?.ended;
  const toggle = togglePatch(deck, playback, progress, currentItemId);

  return (
    <section
      className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line bg-surface px-3 py-2"
      aria-label="Музика"
    >
      <Music2 className={cn('size-4', playing ? 'text-accent' : 'text-ink-mute')} aria-hidden />
      <select
        value={playback.itemId ?? ''}
        onChange={(e) => {
          e.currentTarget.blur();
          onChange(e.target.value ? { itemId: e.target.value, playing: true } : { itemId: null });
        }}
        className="h-9 w-52 rounded-lg border border-line bg-bg px-2 text-sm"
        aria-label="Трек"
      >
        <option value="">Музика вимкнена</option>
        {tracks.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title === item.audio!.name ? item.title : `${item.title} — ${item.audio!.name}`}
          </option>
        ))}
      </select>
      <button
        type="button"
        className={cn(
          button,
          'bg-accent font-semibold text-accent-ink hover:bg-accent-strong hover:text-accent-ink',
        )}
        onClick={() => toggle && onChange(toggle)}
        title="Музика: пуск / пауза (P)"
        aria-label={playing ? 'Музика: пауза' : 'Музика: пуск'}
      >
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </button>
      <button
        type="button"
        className={button}
        disabled={!active}
        onClick={() => onChange({ seekTo: start, playing: true })}
        title="Музика з початку"
        aria-label="Музика з початку"
      >
        <RotateCcw className="size-4" />
      </button>
      <button
        type="button"
        className={button}
        disabled={!active}
        onClick={() => onChange({ itemId: null })}
        title="Плавно вимкнути музику (S)"
      >
        <Square className="size-4" /> Згасити
      </button>
      <span className="w-12 text-right font-mono text-xs text-ink-soft tabular-nums">
        {formatTime(time)}
      </span>
      <input
        type="range"
        min={start}
        max={end || start + 1}
        step={0.1}
        value={time}
        disabled={!active || end <= start}
        onChange={(e) => setScrub(Number(e.target.value))}
        onPointerUp={(e) => {
          // інакше повзунок перехоплює клавіші пульта
          e.currentTarget.blur();
          if (scrub !== null) onChange({ seekTo: scrub });
        }}
        onKeyUp={() => scrub !== null && onChange({ seekTo: scrub })}
        className="h-2 min-w-32 flex-1 accent-accent"
        aria-label="Позиція музики"
      />
      <span className="w-12 font-mono text-xs text-ink-mute tabular-nums">{formatTime(end)}</span>
      <Volume2 className="size-4 text-ink-mute" aria-hidden />
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={playback.volume}
        onChange={(e) => onChange({ volume: Number(e.target.value) })}
        onPointerUp={(e) => e.currentTarget.blur()}
        className="w-24 accent-accent"
        aria-label="Гучність музики"
      />
      {active && !displayOnline ? (
        <span className="text-xs text-warn">Відкрийте екран — звук іде з нього</span>
      ) : own?.soundBlocked ? (
        <span className="text-xs text-warn" role="status">
          Клацніть один раз по вікну екрана, щоб увімкнути звук
        </span>
      ) : own?.error ? (
        <span className="text-xs text-danger" role="status">
          Не вдалося відтворити файл
        </span>
      ) : null}
    </section>
  );
}
