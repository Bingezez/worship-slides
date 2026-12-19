'use client';

import { useEffect, useRef } from 'react';
import type { LiveItem, Theme } from '@ws/shared';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { quickSections } from '@/lib/control-keys';
import { cn } from '@/lib/utils';

type Props = {
  item: LiveItem;
  theme: Theme;
  /** Індекс слайда в ефірі, якщо цей елемент зараз показується. */
  liveIndex: number | null;
  onShow: (slideIndex: number) => void;
  /** Показувати під слайдом акорди кожного рядка (щоб перевірити їх). */
  showChords?: boolean;
};

/** Слайди поточного елемента: клік = показати. */
export function SlideGrid({ item, theme, liveIndex, onShow, showChords }: Props) {
  const liveRef = useRef<HTMLButtonElement>(null);
  const sections = quickSections(item);

  // Слайд в ефірі завжди на видноті.
  useEffect(() => {
    liveRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [liveIndex, item.id]);

  if (item.slides.length === 0) {
    return <p className="p-6 text-center text-ink-mute">У цьому елементі немає слайдів.</p>;
  }

  return (
    <div className="flex h-full flex-col">
      <div className="grid flex-1 auto-rows-min grid-cols-2 gap-3 overflow-y-auto p-4 md:grid-cols-3 2xl:grid-cols-4">
        {item.slides.map((slide, index) => {
          const live = index === liveIndex;
          const label =
            slide.kind === 'lyrics'
              ? slide.sectionLabel
              : slide.kind === 'image'
                ? `Сторінка ${index + 1}`
                : slide.kind === 'video'
                  ? slide.name
                  : slide.kind === 'title'
                    ? 'Початок'
                    : '';
          return (
            <button
              key={index}
              ref={live ? liveRef : undefined}
              type="button"
              onClick={() => onShow(index)}
              aria-current={live ? 'true' : undefined}
              aria-label={`Показати слайд ${index + 1}${label ? `: ${label}` : ''}`}
              className={cn(
                'group relative overflow-hidden rounded-lg border-2 text-left transition-colors',
                live
                  ? 'border-live shadow-[0_0_0_3px_rgba(239,68,68,.25)]'
                  : 'border-line hover:border-accent',
              )}
            >
              <SlideRenderer mode="thumb" slide={slide} theme={theme} />
              <div
                className={cn(
                  'flex items-center gap-2 px-2 py-1 text-xs',
                  live ? 'bg-live text-white' : 'bg-surface text-ink-mute',
                )}
              >
                <span className="tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {live && <span className="font-bold tracking-wide">LIVE</span>}
              </div>
              {showChords && slide.kind === 'lyrics' && slide.chords?.some(Boolean) && (
                <div className="space-y-0.5 bg-bg px-2 py-1.5" data-testid="slide-chords">
                  {slide.lines.map((line, i) => (
                    <div key={i} className="flex gap-2 text-[11px] leading-tight">
                      <span className="shrink-0 font-mono font-semibold text-accent">
                        {slide.chords?.[i] || '—'}
                      </span>
                      <span className="truncate text-ink-mute">{line}</span>
                    </div>
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {sections.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-4 py-2.5">
          <span className="mr-1 text-xs text-ink-mute">Швидкі секції:</span>
          {sections.map((section) => (
            <button
              key={section.code}
              type="button"
              title={section.label}
              onClick={() => onShow(section.index)}
              className="rounded-md border border-line bg-raised px-2.5 py-1 font-mono text-sm font-semibold hover:border-accent hover:text-accent"
            >
              {section.code}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
