'use client';

import {
  currentSlide,
  itemNumber,
  peekNext,
  resolveTheme,
  type LiveDeck,
  type LiveState,
} from '@ws/shared';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { cn } from '@/lib/utils';

const MODE_LABEL = {
  SLIDE: null,
  BLACK: 'Чорний екран',
  LOGO: 'Логотип',
  SPLASH: 'Заставка',
  CLEAR_TEXT: 'Без тексту',
} as const;

/** Права колонка пульта: «ЗАРАЗ» (те, що бачать глядачі) і «ДАЛІ». */
export function LivePreview({ state, deck }: { state: LiveState; deck: LiveDeck | null }) {
  const current = currentSlide(state, deck);
  const next = peekNext(state, deck);
  const modeLabel = MODE_LABEL[state.mode];
  const number = (id: string) => itemNumber(deck, id);

  return (
    <div className="flex flex-col gap-4 p-4">
      <section aria-label="Зараз на екрані">
        <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-mute uppercase">
          <span className="size-2 rounded-full bg-live" aria-hidden /> Зараз
          {modeLabel && (
            <span className="rounded bg-warn/15 px-1.5 py-0.5 text-warn normal-case">
              {modeLabel}
            </span>
          )}
        </div>
        <div
          className={cn(
            'overflow-hidden rounded-lg border-2',
            state.mode === 'SLIDE' ? 'border-live' : 'border-warn',
          )}
        >
          <SlideRenderer
            mode="preview"
            slide={current?.slide ?? null}
            theme={resolveTheme(deck, state, current?.item ?? null)}
            liveMode={state.mode}
            logoUrl={deck?.logoUrl}
            splashUrl={deck?.splashUrl}
          />
        </div>
        <div className="mt-2 text-base font-semibold text-ink" data-testid="live-name">
          {current ? `${number(current.item.id)}${current.item.title}` : 'Нічого не показується'}
        </div>
        {current && (
          <div className="text-xs text-ink-mute">
            слайд {state.slideIndex + 1} з {current.item.slides.length} · назву бачиш лише ти
          </div>
        )}
      </section>

      <section aria-label="Наступний слайд">
        <div className="mb-1.5 text-xs font-semibold tracking-wider text-ink-mute uppercase">
          Далі
        </div>
        <div className="overflow-hidden rounded-lg border border-line opacity-90">
          <SlideRenderer
            mode="thumb"
            slide={next?.slide ?? null}
            theme={resolveTheme(deck, state, next?.item ?? null)}
          />
        </div>
        <div className="mt-2 text-sm font-medium text-ink-soft" data-testid="next-name">
          {next
            ? next.item.id === current?.item.id
              ? 'Той самий пункт, наступний слайд'
              : `${number(next.item.id)}${next.item.title}`
            : 'Кінець сетліста'}
        </div>
      </section>
    </div>
  );
}
