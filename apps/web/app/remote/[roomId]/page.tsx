'use client';

/**
 * Пульт з телефона (F12): програма служіння списком, великі кнопки, поточний і наступний
 * слайд, режими екрана. Тап на пункт розгортає його: «На екран», «Наступним», слайди пісні.
 */
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Eraser,
  Headphones,
  Image as ImageIcon,
  List,
  Play,
  Square,
  WifiOff,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import {
  currentSlide,
  peekNext,
  resolveTheme,
  type LiveAction,
  type LiveDeck,
  type LiveMode,
  type LiveSlide,
  type LiveState,
} from '@ws/shared';
import { togglePatch } from '@/components/control/AudioBar';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { useLiveRoom } from '@/lib/live';
import { cn } from '@/lib/utils';

function slideText(slide: LiveSlide | undefined): string {
  if (!slide) return '';
  if (slide.kind === 'lyrics' || slide.kind === 'text') return slide.lines.join(' / ');
  if (slide.kind === 'video') return `Відео: ${slide.name}`;
  if (slide.kind === 'title') return slide.title;
  return slide.kind === 'image' ? 'Сторінка презентації' : 'Порожній слайд';
}

const MODES: Array<{ mode: Exclude<LiveMode, 'SLIDE'>; label: string; icon: typeof Square }> = [
  { mode: 'BLACK', label: 'Чорний', icon: Square },
  { mode: 'LOGO', label: 'Лого', icon: CircleDot },
  { mode: 'SPLASH', label: 'Заставка', icon: ImageIcon },
  { mode: 'CLEAR_TEXT', label: 'Без тексту', icon: Eraser },
];

const LIST_KEY = 'ws:remote:list';
const rowAction =
  'flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-raised px-3 text-sm text-ink-soft disabled:opacity-40';

/**
 * Програма служіння на телефоні. Тап на пункт лише розгортає його (щоб випадковий дотик
 * під час гортання не перемкнув екран); на екран — окремою кнопкою або тапом на слайд.
 */
function ProgramList({
  deck,
  state,
  act,
  move,
}: {
  deck: LiveDeck;
  state: LiveState;
  act: (action: LiveAction) => void;
  move: (itemId: string, afterId: string | null) => Promise<string | null>;
}) {
  // undefined — стежимо за тим, що на екрані; null — усе згорнуто; id — розгорнутий пункт.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const openId = picked === undefined ? state.itemId : picked;

  // Екран перейшов на інший пункт: якщо користувач не розглядає щось своє — ідемо слідом.
  useEffect(() => {
    setPicked((p) => (p && p !== state.itemId ? p : undefined));
  }, [state.itemId]);
  useEffect(() => {
    if (picked && picked !== state.itemId) return;
    navRef.current
      ?.querySelector('[data-live="true"]')
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [state.itemId, picked]);

  const liveIndex = deck.items.findIndex((i) => i.id === state.itemId);
  const nextId =
    deck.items.find((i, index) => index > liveIndex && i.type !== 'HEADER' && i.slides.length > 0)
      ?.id ?? null;
  // Пункти програми, які можна переставляти (вступ — не пункт програми).
  const movable = deck.items.filter((i) => !i.id.startsWith('start:'));
  const liveAt = movable.findIndex((i) => i.id === state.itemId);

  async function moveItem(itemId: string, afterId: string | null) {
    setBusy(true);
    const error = await move(itemId, afterId);
    setBusy(false);
    setProblem(error);
  }

  return (
    <nav ref={navRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label="Програма">
      {problem && (
        <p role="alert" className="mx-1 mb-2 rounded-lg bg-warn/15 px-3 py-2 text-sm text-warn">
          {problem}
        </p>
      )}
      {deck.items.map((item, index) => {
        if (item.type === 'HEADER')
          return (
            <div
              key={item.id}
              className="mt-3 mb-1 border-b border-line px-2 pb-1 text-xs font-semibold tracking-wide text-accent uppercase"
            >
              {item.title}
            </div>
          );
        const live = item.id === state.itemId;
        const open = item.id === openId;
        const intro = item.id.startsWith('start:');
        const at = movable.findIndex((i) => i.id === item.id);
        const number = intro
          ? ''
          : deck.items
              .slice(0, index + 1)
              .filter((i) => i.type !== 'HEADER' && !i.id.startsWith('start:')).length;
        return (
          <div
            key={item.id}
            data-live={live}
            className={cn(
              'mb-1 rounded-xl border',
              live
                ? 'border-live bg-raised'
                : open
                  ? 'border-line bg-surface'
                  : 'border-transparent',
              liveIndex !== -1 && index < liveIndex && !open && 'opacity-55',
            )}
          >
            <button
              type="button"
              onClick={() => setPicked(open ? null : item.id)}
              aria-expanded={open}
              aria-current={live ? 'true' : undefined}
              className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left"
            >
              <span className="w-5 shrink-0 text-right text-sm text-ink-mute tabular-nums">
                {number}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate', (live || open) && 'font-semibold')}>
                  {item.title}
                </span>
                {item.subtitle && (
                  <span className="block truncate text-xs text-ink-mute">{item.subtitle}</span>
                )}
              </span>
              {item.stage?.key && (
                <span className="shrink-0 text-sm font-semibold text-accent">{item.stage.key}</span>
              )}
              {item.audio && (
                <Headphones className="size-4 shrink-0 text-ink-mute" aria-label="З музикою" />
              )}
              {live ? (
                <span className="shrink-0 rounded-full bg-live px-2 py-0.5 text-xs font-semibold text-white">
                  На екрані
                </span>
              ) : (
                item.id === nextId && (
                  <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-ink-soft">
                    наступна
                  </span>
                )
              )}
            </button>

            {open && (
              <div className="space-y-2 px-2 pb-2">
                <div className="flex gap-2" role="group" aria-label={`Дії: ${item.title}`}>
                  {item.slides.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        act({ type: 'goto', itemId: item.id, slideIndex: 0 });
                        setPicked(undefined);
                      }}
                      className={cn(
                        rowAction,
                        'flex-1 border-accent bg-accent/15 font-semibold text-accent',
                      )}
                    >
                      <Play className="size-4" aria-hidden /> {live ? 'З початку' : 'На екран'}
                    </button>
                  )}
                  {!intro && at !== -1 && (
                    <>
                      {!live && (
                        <button
                          type="button"
                          className={cn(rowAction, 'flex-1')}
                          disabled={busy || item.id === nextId}
                          onClick={() => void moveItem(item.id, movable[liveAt]?.id ?? null)}
                        >
                          Наступним
                        </button>
                      )}
                      <button
                        type="button"
                        className={rowAction}
                        disabled={busy || at === 0}
                        onClick={() => void moveItem(item.id, movable[at - 2]?.id ?? null)}
                        aria-label={`Пересунути «${item.title}» вище`}
                      >
                        <ArrowUp className="size-4" />
                      </button>
                      <button
                        type="button"
                        className={rowAction}
                        disabled={busy || at === movable.length - 1}
                        onClick={() => void moveItem(item.id, movable[at + 1]?.id ?? null)}
                        aria-label={`Пересунути «${item.title}» нижче`}
                      >
                        <ArrowDown className="size-4" />
                      </button>
                    </>
                  )}
                </div>
                {item.slides.length > 1 && (
                  <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Слайди">
                    {item.slides.map((slide, slideIndex) => {
                      const onAir = live && slideIndex === state.slideIndex;
                      const text = slideText(slide);
                      return (
                        <button
                          key={slideIndex}
                          type="button"
                          aria-label={`Слайд ${slideIndex + 1}: ${text}`}
                          aria-current={onAir ? 'true' : undefined}
                          onClick={() => {
                            act({ type: 'goto', itemId: item.id, slideIndex });
                            setPicked(undefined);
                          }}
                          className={cn(
                            'min-h-11 rounded-lg border px-2 py-1.5 text-left text-xs',
                            onAir
                              ? 'border-live bg-live/15 text-ink'
                              : 'border-line bg-bg text-ink-soft active:bg-raised',
                          )}
                        >
                          {slide.kind === 'lyrics' && slide.isFirstOfSection && (
                            <span className="block text-[11px] font-semibold text-accent">
                              {slide.sectionLabel}
                            </span>
                          )}
                          <span className="line-clamp-2">{text || '—'}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function Remote() {
  const { roomId } = useParams<{ roomId: string }>();
  const token = useSearchParams().get('t');
  const { state, deck, dispatch, move, error, connected, audioProgress } = useLiveRoom(
    roomId,
    'remote',
    { token },
  );
  // Програму видно одразу; кнопка в шапці перемикає на великий слайд (і запам'ятовує вибір).
  const [listOpen, setListOpen] = useState(true);
  useEffect(() => {
    if (localStorage.getItem(LIST_KEY) === '0') setListOpen(false);
  }, []);
  const toggleList = () => {
    localStorage.setItem(LIST_KEY, listOpen ? '0' : '1');
    setListOpen(!listOpen);
  };

  const current = currentSlide(state, deck);
  const next = peekNext(state, deck);
  const act = (action: LiveAction) => {
    navigator.vibrate?.(12);
    dispatch(action);
  };

  if (error) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{error}</p>
        <Link
          href={`/login?next=${encodeURIComponent(`/remote/${roomId}`)}`}
          className="text-accent underline"
        >
          Увійти в обліковий запис
        </Link>
      </main>
    );
  }

  return (
    <main className="flex h-dvh flex-col bg-bg select-none">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">
            {current?.item.title ?? deck?.name ?? 'Пульт'}
          </div>
          <div className="text-xs text-ink-mute">
            {current
              ? `Слайд ${state.slideIndex + 1} з ${current.item.slides.length}`
              : 'Очікування сетліста'}
          </div>
        </div>
        {!connected && (
          <span className="flex items-center gap-1 text-xs text-warn" role="status">
            <WifiOff className="size-4" aria-hidden /> Немає зв’язку
          </span>
        )}
        <button
          type="button"
          onClick={toggleList}
          aria-pressed={listOpen}
          className={cn(
            'rounded-lg border p-2.5',
            listOpen ? 'border-accent bg-accent/15 text-accent' : 'border-line text-ink-soft',
          )}
          aria-label="Список пісень"
          title={listOpen ? 'Показати великий слайд' : 'Показати програму'}
        >
          <List className="size-5" />
        </button>
      </header>

      {listOpen && deck ? (
        <>
          <section className="flex gap-3 p-3" aria-label="Зараз на екрані">
            <div
              className={cn(
                'w-[42%] shrink-0 self-start overflow-hidden rounded-lg border-2',
                state.mode === 'SLIDE' ? 'border-live' : 'border-warn',
              )}
            >
              <SlideRenderer
                mode="preview"
                slide={current?.slide ?? null}
                theme={resolveTheme(deck, state, current?.item ?? null)}
                liveMode={state.mode}
                logoUrl={deck.logoUrl}
                splashUrl={deck.splashUrl}
              />
            </div>
            <div className="min-w-0 flex-1 text-sm">
              <div className="text-xs font-semibold tracking-wider text-ink-mute uppercase">
                Далі
              </div>
              <div className="mt-0.5 line-clamp-3 text-ink-soft">
                {next ? slideText(next.slide) : 'Кінець сетліста'}
              </div>
              {next && next.item.id !== current?.item.id && (
                <div className="mt-0.5 truncate text-accent">→ {next.item.title}</div>
              )}
            </div>
          </section>
          <ProgramList deck={deck} state={state} act={act} move={move} />
        </>
      ) : (
        <section className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <div
            className={cn(
              'overflow-hidden rounded-xl border-2',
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
          <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-surface px-3 py-2">
            <div className="text-xs font-semibold tracking-wider text-ink-mute uppercase">Далі</div>
            <div className="mt-1 text-ink-soft">
              {next ? slideText(next.slide) : 'Кінець сетліста'}
            </div>
            {next && next.item.id !== current?.item.id && (
              <div className="mt-1 text-sm text-accent">→ {next.item.title}</div>
            )}
          </div>
        </section>
      )}

      <footer className="space-y-2 border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {current?.slide.kind === 'video' && (
          <div className="grid grid-cols-4 gap-2" role="group" aria-label="Керування відео">
            <button
              type="button"
              onClick={() => act({ type: 'video', patch: { seekTo: 0, playing: true } })}
              className="h-12 rounded-xl border border-line bg-raised text-sm text-ink-soft"
            >
              З початку
            </button>
            <button
              type="button"
              onClick={() => act({ type: 'video', patch: { playing: !state.video.playing } })}
              className="col-span-2 h-12 rounded-xl border border-accent bg-accent/15 text-sm font-semibold text-accent"
            >
              {state.video.playing ? 'Пауза' : 'Пуск'}
            </button>
            <button
              type="button"
              aria-pressed={state.video.muted}
              onClick={() => act({ type: 'video', patch: { muted: !state.video.muted } })}
              className={cn(
                'h-12 rounded-xl border text-sm',
                state.video.muted
                  ? 'border-warn bg-warn/20 text-warn'
                  : 'border-line bg-raised text-ink-soft',
              )}
            >
              Без звуку
            </button>
          </div>
        )}
        {deck?.items.some((i) => i.audio) && (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Музика">
            <button
              type="button"
              onClick={() => {
                const patch = togglePatch(deck, state.audio, audioProgress, state.itemId);
                if (patch) act({ type: 'audio', patch });
              }}
              className="h-12 rounded-xl border border-accent bg-accent/15 text-sm font-semibold text-accent"
            >
              {state.audio.playing && !audioProgress?.ended ? 'Музика: пауза' : 'Музика: пуск'}
            </button>
            <button
              type="button"
              disabled={!state.audio.itemId}
              onClick={() => act({ type: 'audio', patch: { itemId: null } })}
              className="h-12 rounded-xl border border-line bg-raised text-sm text-ink-soft disabled:opacity-40"
            >
              Згасити
            </button>
          </div>
        )}
        <div className="grid auto-cols-fr grid-flow-col gap-2">
          {MODES.filter(({ mode }) => mode !== 'SPLASH' || deck?.splashUrl).map(
            ({ mode, label, icon: Icon }) => (
              <button
                key={mode}
                type="button"
                aria-pressed={state.mode === mode}
                onClick={() => act({ type: 'mode', mode: state.mode === mode ? 'SLIDE' : mode })}
                className={cn(
                  'flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-medium',
                  state.mode === mode
                    ? 'border-warn bg-warn/20 text-warn'
                    : 'border-line bg-raised text-ink-soft',
                )}
              >
                <Icon className="size-4" aria-hidden /> {label}
              </button>
            ),
          )}
        </div>
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <button
            type="button"
            onClick={() => act({ type: 'prev' })}
            className={cn(
              'flex items-center justify-center rounded-2xl border border-line bg-raised active:bg-line',
              listOpen ? 'h-16' : 'h-24',
            )}
            aria-label="Попередній слайд"
          >
            <ChevronLeft className="size-10" />
          </button>
          <button
            type="button"
            onClick={() => act({ type: 'next' })}
            className={cn(
              'flex items-center justify-center gap-1 rounded-2xl bg-accent text-xl font-bold text-accent-ink active:bg-accent-strong',
              listOpen ? 'h-16' : 'h-24',
            )}
          >
            Далі <ChevronRight className="size-9" aria-hidden />
          </button>
        </div>
      </footer>
    </main>
  );
}

export default function RemotePage() {
  return (
    <Suspense>
      <Remote />
    </Suspense>
  );
}
