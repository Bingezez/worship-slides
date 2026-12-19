'use client';

/** Керування відео на екрані з пульта: пуск/пауза, перемотування, гучність, швидкість, повтор. */
import {
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { VIDEO_RATES, type VideoPatch, type VideoPlayback, type VideoProgress } from '@ws/shared';
import { cn } from '@/lib/utils';

type Props = {
  name: string;
  playback: VideoPlayback;
  /** Хід відтворення з екрана; null — екран ще не повідомив (або не підключений). */
  progress: VideoProgress | null;
  onChange: (patch: VideoPatch) => void;
};

export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Нова позиція після кроку перемотування, у межах ролика. */
export function seekBy(progress: VideoProgress | null, delta: number): number {
  const time = (progress?.time ?? 0) + delta;
  const max = progress && progress.duration > 0 ? progress.duration : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(0, time), max);
}

const button =
  'flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-sm text-ink-soft transition-colors hover:border-line-strong hover:text-ink';

export function VideoControls({ name, playback, progress, onChange }: Props) {
  const duration = progress?.duration ?? 0;
  // Поки тягнемо повзунок, показуємо його значення, а не час з екрана.
  const [scrub, setScrub] = useState<number | null>(null);
  useEffect(() => setScrub(null), [playback.seq]);
  const time = scrub ?? progress?.time ?? 0;
  const silent = playback.muted || playback.volume === 0;

  return (
    <section className="border-b border-line bg-surface px-4 py-3" aria-label="Керування відео">
      <div className="mb-2 flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        {!progress && <span className="text-xs text-ink-mute">Екран ще не відтворює це відео</span>}
        {progress?.soundBlocked && (
          <span className="rounded bg-warn/15 px-2 py-0.5 text-xs text-warn" role="status">
            Браузер вимкнув звук — клацніть один раз по вікну екрана
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="w-12 text-right font-mono text-xs text-ink-soft tabular-nums">
          {formatTime(time)}
        </span>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(time, duration || 1)}
          disabled={duration === 0}
          onChange={(e) => setScrub(Number(e.target.value))}
          onPointerUp={(e) => {
            // інакше повзунок перехоплює клавіші пульта
            e.currentTarget.blur();
            if (scrub !== null) onChange({ seekTo: scrub });
          }}
          onKeyUp={() => scrub !== null && onChange({ seekTo: scrub })}
          className="h-2 flex-1 accent-accent"
          aria-label="Позиція відео"
        />
        <span className="w-12 font-mono text-xs text-ink-mute tabular-nums">
          {formatTime(duration)}
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onChange({ playing: !playback.playing })}
          className={cn(
            button,
            'w-28 bg-accent font-semibold text-accent-ink hover:bg-accent-strong hover:text-accent-ink',
          )}
          title="Пуск / пауза (K)"
        >
          {playback.playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          {playback.playing ? 'Пауза' : 'Пуск'}
        </button>
        <button
          type="button"
          className={button}
          onClick={() => onChange({ seekTo: 0, playing: true })}
          title="З початку"
        >
          <RotateCcw className="size-4" />
        </button>
        <button
          type="button"
          className={button}
          onClick={() => onChange({ seekTo: seekBy(progress, -10) })}
          title="Назад на 10 с ([)"
        >
          <SkipBack className="size-4" /> 10
        </button>
        <button
          type="button"
          className={button}
          onClick={() => onChange({ seekTo: seekBy(progress, 10) })}
          title="Вперед на 10 с (])"
        >
          10 <SkipForward className="size-4" />
        </button>

        <div className="ml-2 flex items-center gap-2">
          <button
            type="button"
            className={cn(button, 'px-2.5', silent && 'border-warn text-warn')}
            onClick={() => onChange({ muted: !playback.muted })}
            aria-pressed={playback.muted}
            title="Без звуку (M)"
          >
            {silent ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={playback.muted ? 0 : playback.volume}
            onChange={(e) => onChange({ volume: Number(e.target.value), muted: false })}
            onPointerUp={(e) => e.currentTarget.blur()}
            className="w-28 accent-accent"
            aria-label="Гучність"
          />
          <span className="w-9 text-xs text-ink-mute tabular-nums">
            {Math.round((playback.muted ? 0 : playback.volume) * 100)}%
          </span>
        </div>

        <label className="ml-2 flex items-center gap-2 text-xs text-ink-mute">
          Швидкість
          <select
            value={playback.rate}
            onChange={(e) => onChange({ rate: Number(e.target.value) })}
            className="h-10 rounded-lg border border-line bg-bg px-2 text-sm text-ink"
            aria-label="Швидкість відтворення"
          >
            {VIDEO_RATES.map((rate) => (
              <option key={rate} value={rate}>
                {rate}×
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className={cn(button, playback.loop && 'border-accent text-accent')}
          onClick={() => onChange({ loop: !playback.loop })}
          aria-pressed={playback.loop}
          title="Повторювати"
        >
          <Repeat className="size-4" /> Повтор
        </button>
      </div>
    </section>
  );
}
