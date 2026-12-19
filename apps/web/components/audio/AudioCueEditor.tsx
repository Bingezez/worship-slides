'use client';

/** Налаштування музики пункту: трек, обрізка на хвилі, гучність, повтор, згасання, де грає. */
import { Pause, Play, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { defaultCue, type AudioCue, type Media, type YoutubeInfo } from '@ws/shared';
import { formatTime } from '@/components/control/VideoControls';
import { Badge, Button, Input, Select, Switch } from '@/components/ui';
import { useMedia } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { AudioPicker } from './AudioPicker';

const MIN_LENGTH = 0.5;

type Drag = 'start' | 'end';

function Waveform({
  media,
  cue,
  time,
  onSeek,
  onTrim,
}: {
  media: Media;
  cue: AudioCue;
  time: number | null;
  onSeek: (time: number) => void;
  onTrim: (patch: Pick<AudioCue, 'start' | 'end'>) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ kind: Drag; value: number } | null>(null);
  const total = media.duration ?? 0;
  if (total <= 0) {
    return <p className="text-xs text-ink-mute">Для цього файлу обрізка недоступна.</p>;
  }
  const start = drag?.kind === 'start' ? drag.value : cue.start;
  const end = drag?.kind === 'end' ? drag.value : (cue.end ?? total);
  const at = (clientX: number) => {
    const rect = box.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * total;
  };
  const clamp = (kind: Drag, value: number) =>
    kind === 'start'
      ? Math.max(0, Math.min(value, end - MIN_LENGTH))
      : Math.min(total, Math.max(value, start + MIN_LENGTH));
  const commit = (kind: Drag, value: number) => {
    const v = Math.round(clamp(kind, value) * 10) / 10;
    onTrim(
      kind === 'start'
        ? { start: v, end: cue.end }
        : { start: cue.start, end: v >= total - 0.15 ? null : v },
    );
  };
  const peaks = media.peaks ?? Array.from({ length: 120 }, () => 0.35);
  const pct = (v: number) => `${(v / total) * 100}%`;

  const handle = (kind: Drag, value: number, label: string) => (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(value)}
      aria-valuetext={formatTime(value)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 0.5 : e.key === 'ArrowLeft' ? -0.5 : 0;
        if (!step) return;
        e.preventDefault();
        commit(kind, value + step);
      }}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ kind, value });
      }}
      onPointerMove={(e) => drag && setDrag({ kind, value: clamp(kind, at(e.clientX)) })}
      onPointerUp={() => {
        if (drag) commit(kind, drag.value);
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      className="absolute top-0 bottom-0 z-10 w-4 -translate-x-1/2 cursor-ew-resize touch-none"
      style={{ left: pct(value) }}
    >
      <span className="mx-auto block h-full w-1 rounded bg-accent" />
    </div>
  );

  return (
    <div>
      <div
        ref={box}
        className="relative h-16 cursor-pointer rounded-lg bg-bg select-none"
        onPointerDown={(e) => onSeek(at(e.clientX))}
      >
        <svg
          viewBox={`0 0 ${peaks.length} 100`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full text-accent"
          aria-hidden
        >
          {peaks.map((p, i) => {
            const t = (i / peaks.length) * total;
            const h = Math.max(3, p * 92);
            return (
              <rect
                key={i}
                x={i + 0.15}
                width={0.7}
                y={50 - h / 2}
                height={h}
                fill="currentColor"
                opacity={t >= start && t <= end ? 0.75 : 0.18}
              />
            );
          })}
        </svg>
        {time !== null && (
          <span
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-white"
            style={{ left: pct(time) }}
          />
        )}
        {handle('start', start, 'Початок музики')}
        {handle('end', end, 'Кінець музики')}
      </div>
      <div className="mt-1 flex justify-between text-xs text-ink-mute tabular-nums">
        <span>від {formatTime(start)}</span>
        <span>звучить {formatTime(end - start)}</span>
        <span>до {formatTime(end)}</span>
      </div>
    </div>
  );
}

type Props = {
  cue: AudioCue | null;
  onChange: (cue: AudioCue | null) => void;
  /** Назви пунктів від цього й далі — для вибору «грає до». */
  following: string[];
  disabled?: boolean;
  /** Чи можна зовсім прибрати музику (для пункту-треку — ні). */
  removable?: boolean;
  onPicked?: (media: Media) => void;
  onPickedYoutube?: (info: YoutubeInfo) => void;
};

export function AudioCueEditor({
  cue,
  onChange,
  following,
  disabled,
  removable = true,
  onPicked,
  onPickedYoutube,
}: Props) {
  const library = useMedia();
  const media = library.data?.find((m) => m.id === cue?.mediaId) ?? null;
  const [picker, setPicker] = useState(false);
  const [time, setTime] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  const stop = () => {
    audio.current?.pause();
    setPlaying(false);
  };
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [cue?.mediaId],
  );

  function listen(from: number) {
    if (!media || !cue) return;
    const el = (audio.current ??= new Audio(media.url));
    el.volume = cue.volume;
    el.currentTime = from;
    el.ontimeupdate = () => setTime(el.currentTime);
    el.onended = () => setPlaying(false);
    el.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  }
  // Прослуховування зупиняється там, де музика обрізана.
  useEffect(() => {
    if (playing && cue && cue.end !== null && time !== null && time >= cue.end) stop();
  }, [playing, time, cue]);
  useEffect(() => {
    if (audio.current && cue) audio.current.volume = cue.volume;
  }, [cue]);

  const patch = (p: Partial<AudioCue>) => cue && onChange({ ...cue, ...p });
  const picked = (m: Media) => {
    stop();
    setTime(null);
    onChange(
      cue
        ? { ...cue, mediaId: m.id, youtubeId: null, name: '', start: 0, end: null }
        : defaultCue(m.id),
    );
    onPicked?.(m);
  };
  const max = following.length;

  return (
    <div
      className="space-y-3 rounded-lg border border-line bg-raised/40 p-3"
      aria-label="Музика пункту"
      role="group"
    >
      <div className="flex flex-wrap items-center gap-2">
        {cue && media && (
          <Button
            size="sm"
            className="size-8 px-0"
            onClick={() => (playing ? stop() : listen(cue.start))}
            aria-label={playing ? 'Зупинити прослуховування' : 'Прослухати тут'}
          >
            {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          </Button>
        )}
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-sm',
            !media && !cue?.youtubeId && 'text-ink-mute',
          )}
        >
          {!cue
            ? 'Музику не вибрано'
            : cue.youtubeId
              ? cue.name || 'Музика з YouTube'
              : (media?.name ?? (library.data ? 'Файл видалено з медіатеки' : '…'))}
        </span>
        {cue?.youtubeId && <Badge tone="accent">YouTube · без скачування</Badge>}
        {!disabled && (
          <Button size="sm" onClick={() => setPicker(true)}>
            {cue ? 'Змінити трек' : 'Вибрати музику'}
          </Button>
        )}
        {!disabled && cue && removable && (
          <Button
            size="sm"
            variant="ghost"
            className="hover:text-danger"
            onClick={() => {
              stop();
              onChange(null);
            }}
          >
            <Trash2 className="size-4" /> Прибрати музику
          </Button>
        )}
      </div>

      {cue && (media || cue.youtubeId) && (
        <fieldset disabled={disabled} className="space-y-3">
          {media ? (
            <Waveform
              key={media.id}
              media={media}
              cue={cue}
              time={time}
              onSeek={listen}
              onTrim={patch}
            />
          ) : (
            <div className="flex flex-wrap items-end gap-3 text-xs text-ink-mute">
              <label>
                Почати з, секунд
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={cue.start}
                  onChange={(e) => patch({ start: Math.max(0, Number(e.target.value) || 0) })}
                  className="mt-1 h-9 w-28"
                  aria-label="Почати з секунди"
                />
              </label>
              <a
                href={`https://www.youtube.com/watch?v=${cue.youtubeId}&t=${Math.floor(cue.start)}s`}
                target="_blank"
                rel="noreferrer"
                className="pb-2 text-accent hover:underline"
              >
                Послухати на YouTube
              </a>
              <span className="basis-full">
                Грає прямо з YouTube: потрібен інтернет, можлива реклама на початку.
              </span>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-ink-mute">
              Грає
              <Select
                className="mt-1 h-9"
                value={cue.span === null ? 'all' : String(cue.span)}
                onChange={(e) =>
                  patch({ span: e.target.value === 'all' ? null : Number(e.target.value) })
                }
                aria-label="Де грає музика"
              >
                <option value="1">Лише на цьому пункті</option>
                {following.slice(1).map((title, i) => (
                  <option key={i} value={i + 2}>
                    До кінця пункту «{title}»
                  </option>
                ))}
                {cue.span !== null && cue.span > Math.max(1, max) && (
                  <option value={cue.span}>Ще {cue.span - 1} наступних пунктів</option>
                )}
                <option value="all">До кінця програми</option>
              </Select>
            </label>
            <label className="text-xs text-ink-mute">
              Гучність {Math.round(cue.volume * 100)}%
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={cue.volume}
                onChange={(e) => patch({ volume: Number(e.target.value) })}
                className="mt-3 block w-full accent-accent"
                aria-label="Гучність треку"
              />
            </label>
            <label className="text-xs text-ink-mute">
              Плавно з’являється: {cue.fadeIn} с
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={cue.fadeIn}
                onChange={(e) => patch({ fadeIn: Number(e.target.value) })}
                className="mt-2 block w-full accent-accent"
                aria-label="Плавна поява"
              />
            </label>
            <label className="text-xs text-ink-mute">
              Плавно згасає: {cue.fadeOut} с
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={cue.fadeOut}
                onChange={(e) => patch({ fadeOut: Number(e.target.value) })}
                className="mt-2 block w-full accent-accent"
                aria-label="Плавне згасання"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Switch
              checked={cue.autoplay}
              onChange={(autoplay) => patch({ autoplay })}
              label="Вмикати автоматично"
              disabled={disabled}
            />
            <Switch
              checked={cue.loop}
              onChange={(loop) => patch({ loop })}
              label="Повторювати по колу"
              disabled={disabled}
            />
          </div>
        </fieldset>
      )}
      <AudioPicker
        open={picker}
        onOpenChange={setPicker}
        onPick={picked}
        onPickYoutube={(info) => {
          stop();
          setTime(null);
          onChange({
            ...(cue ?? defaultCue('')),
            mediaId: '',
            youtubeId: info.id,
            name: info.title,
            start: info.start,
            end: null,
          });
          onPickedYoutube?.(info);
        }}
      />
    </div>
  );
}
