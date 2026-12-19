'use client';

/**
 * ЕКРАН ДЛЯ СПІВАКІВ: поточні слова великим шрифтом, що буде далі, назва пункту, тональність,
 * ноти й підказки, годинник. Лише приймає стан; звук тут не грає.
 */
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { currentSlide, DEFAULT_STAGE, itemNumber, peekNext, type LiveMode } from '@ws/shared';
import { isTyping, keyToCommand } from '@/lib/control-keys';
import {
  enterFullscreen,
  toggleFullscreen,
  useAutoFullscreen,
  useOpenerLink,
  useWakeLock,
} from '@/lib/fullscreen';
import { useLiveRoom } from '@/lib/live';
import { fitFont, stageLines } from '@/lib/stage';

const MODE_NOTE: Record<Exclude<LiveMode, 'SLIDE'>, string> = {
  BLACK: 'чорний екран',
  LOGO: 'логотип',
  SPLASH: 'заставку',
  CLEAR_TEXT: 'фон без тексту',
};

function useNow(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function Countdown({ until, finished }: { until: string; finished: string }) {
  const now = useNow();
  if (!now) return null;
  const left = Math.max(0, Math.floor((new Date(until).getTime() - now.getTime()) / 1000));
  if (left === 0) return <span>{finished}</span>;
  const h = Math.floor(left / 3600);
  const m = String(Math.floor((left % 3600) / 60)).padStart(h ? 2 : 1, '0');
  const s = String(left % 60).padStart(2, '0');
  return (
    <span className="tabular-nums">
      {h ? `${h}:` : ''}
      {m}:{s}
    </span>
  );
}

function Stage() {
  const { roomId } = useParams<{ roomId: string }>();
  const search = useSearchParams();
  const { needsClick } = useAutoFullscreen(search.get('fs') === '1', false);
  useOpenerLink('stage', search.get('fs') === '1', false);
  useWakeLock();
  const { state, deck, error, connected, forwardKey } = useLiveRoom(roomId, 'stage');
  const now = useNow();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyF') return toggleFullscreen(false);
      // Клікер може «дивитись» у це вікно: передаємо клавішу пульту.
      if (isTyping(e.target) || !keyToCommand(e)) return;
      e.preventDefault();
      forwardKey({ code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [forwardKey]);

  const options = deck?.stage ?? DEFAULT_STAGE;
  const current = currentSlide(state, deck);
  const next = peekNext(state, deck);
  const notes = current?.item.stage;
  const hasNotes = options.showNotes && Boolean(notes?.notes.trim() || notes?.imageUrl);
  const width = hasNotes ? 62 : 92;
  const slide = current?.slide ?? null;
  const now_ = stageLines(slide);
  const then = stageLines(next?.slide);
  const section = slide?.kind === 'lyrics' ? slide.sectionLabel : null;
  const chords = options.showChords && slide?.kind === 'lyrics' ? slide.chords : undefined;
  // з акордами кожен рядок удвічі вищий — місця під слова менше
  const rows = chords?.some(Boolean) ? 1.5 : 1;
  const music = [notes?.key, notes?.tempo ? `${notes.tempo} BPM` : null]
    .filter(Boolean)
    .join(' · ');
  // Наступний пункт програми — видно завжди, щоб співаки готувались заздалегідь.
  const order = deck?.items ?? [];
  const upcoming = order
    .slice(order.findIndex((i) => i.id === current?.item.id) + 1)
    .find((i) => i.type !== 'HEADER' && i.slides.length > 0);
  const nextLabel = !next
    ? 'Кінець програми'
    : next.item.id !== current?.item.id
      ? `→ ${itemNumber(deck, next.item.id)}${next.item.title}`
      : next.slide.kind === 'lyrics' && next.slide.isFirstOfSection
        ? next.slide.sectionLabel
        : '';

  return (
    <div
      className="fixed inset-0 flex cursor-none flex-col overflow-hidden bg-black text-white"
      onDoubleClick={() => toggleFullscreen(false)}
      data-testid="stage"
    >
      <header className="flex shrink-0 items-center gap-[2vw] border-b border-white/15 px-[2vw] py-[1.2vh]">
        <div
          className="min-w-0 flex-1 truncate text-[3.4vh] font-semibold"
          data-testid="stage-name"
        >
          {current
            ? `${itemNumber(deck, current.item.id)}${current.item.title}`
            : 'Екран для співаків'}
        </div>
        {section && (
          <div className="rounded-[0.8vh] bg-white/15 px-[1vw] py-[0.3vh] text-[2.8vh] font-semibold">
            {section}
          </div>
        )}
        {current && (
          <div className="text-[2.6vh] text-white/60 tabular-nums">
            {state.slideIndex + 1} / {current.item.slides.length}
          </div>
        )}
        {music && <div className="text-[3vh] font-semibold text-amber-300">{music}</div>}
        {state.audio.itemId && state.audio.playing && (
          <div className="text-[2.6vh] text-emerald-300">♫ музика</div>
        )}
        {options.showClock && now && (
          <div className="text-[3.4vh] font-semibold tabular-nums" aria-label="Годинник">
            {now.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}
          </div>
        )}
      </header>

      {state.mode !== 'SLIDE' && (
        <div className="shrink-0 bg-amber-400 px-[2vw] py-[0.6vh] text-center text-[2.6vh] font-semibold text-black">
          Глядачі зараз бачать {MODE_NOTE[state.mode]}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <section
            className="flex min-h-0 flex-1 flex-col items-center justify-center px-[3vw] text-center leading-[1.2] font-bold"
            style={{
              fontSize: fitFont(
                now_.lines,
                width,
                (options.showNext ? 42 : 62) / rows,
                7,
                options.textScale,
                now_.wrap,
              ),
            }}
            aria-label="Зараз"
            data-testid="stage-now"
          >
            {slide?.kind === 'image' ? (
              <img src={slide.url} alt="" className="max-h-full max-w-full object-contain" />
            ) : slide?.kind === 'countdown' ? (
              <>
                <div className="text-[0.45em] font-semibold text-white/70">{slide.title}</div>
                <Countdown until={slide.until} finished={slide.finished} />
              </>
            ) : (
              now_.lines.map((line, i) => (
                <div key={i}>
                  {chords?.[i] && (
                    <div
                      className="font-mono text-[0.42em] leading-tight font-semibold whitespace-pre text-yellow-300"
                      data-testid="stage-chords"
                    >
                      {chords[i]}
                    </div>
                  )}
                  <div
                    className={
                      slide?.kind === 'blank' || slide?.kind === 'video'
                        ? 'font-semibold text-white/40'
                        : now_.wrap
                          ? ''
                          : 'whitespace-nowrap'
                    }
                  >
                    {line}
                  </div>
                </div>
              ))
            )}
          </section>

          {options.showNext && (
            <section
              className="shrink-0 border-t border-white/15 px-[3vw] py-[1.6vh]"
              aria-label="Далі"
              data-testid="stage-next"
            >
              <div className="mb-[0.6vh] flex items-baseline gap-[1.2vw] text-[2.4vh] font-semibold tracking-wider text-amber-300 uppercase">
                Далі <span className="tracking-normal text-white/70 normal-case">{nextLabel}</span>
              </div>
              <div
                className="h-[19vh] overflow-hidden text-center leading-[1.2] font-semibold text-amber-100/90"
                style={{
                  fontSize: fitFont(then.lines, width, 18, 3.4, options.textScale, then.wrap),
                }}
              >
                {next?.slide.kind === 'image'
                  ? 'Картинка'
                  : then.lines.map((line, i) => (
                      <div key={i} className={then.wrap ? '' : 'whitespace-nowrap'}>
                        {line}
                      </div>
                    ))}
              </div>
            </section>
          )}
        </main>

        {hasNotes && notes && (
          <aside
            className="flex w-[30vw] shrink-0 flex-col gap-[1.5vh] border-l border-white/15 p-[1.6vw]"
            aria-label="Ноти й підказки"
            data-testid="stage-notes"
          >
            <div className="text-[2.2vh] font-semibold tracking-wider text-amber-300 uppercase">
              Ноти й підказки
            </div>
            {notes.notes.trim() && (
              <pre
                className="font-mono leading-snug whitespace-pre-wrap text-yellow-300"
                style={{ fontSize: `calc(2.6vh * ${options.textScale})` }}
              >
                {notes.notes}
              </pre>
            )}
            {notes.imageUrl && (
              <img
                src={notes.imageUrl}
                alt="Ноти"
                className="min-h-0 flex-1 rounded-[0.6vh] bg-white object-contain"
              />
            )}
          </aside>
        )}
      </div>

      {current && (
        <footer
          className="flex shrink-0 items-baseline gap-[1.2vw] border-t border-white/15 bg-white/5 px-[2vw] py-[1vh] text-[2.8vh]"
          data-testid="stage-upcoming"
        >
          <span className="text-[2.2vh] font-semibold tracking-wider text-amber-300 uppercase">
            Далі за програмою
          </span>
          <span className="min-w-0 flex-1 truncate font-semibold">
            {upcoming ? `${itemNumber(deck, upcoming.id)}${upcoming.title}` : 'кінець програми'}
          </span>
          {upcoming?.stage?.key && (
            <span className="font-semibold text-amber-300">{upcoming.stage.key}</span>
          )}
        </footer>
      )}

      {needsClick && (
        <button
          type="button"
          onClick={() => void enterFullscreen(false)}
          className="absolute inset-0 z-10 flex cursor-pointer items-center justify-center bg-black/80 text-4xl font-bold"
        >
          Натисніть будь-яку клавішу на пульті — екран для співаків розгорнеться
        </button>
      )}
      {!deck && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black text-center">
          <div className="text-2xl font-semibold text-white/80">Екран для співаків</div>
          <div className="rounded-xl border border-white/20 px-6 py-3 font-mono text-5xl font-bold tracking-[0.3em]">
            {roomId.toUpperCase()}
          </div>
          <div className="max-w-md text-white/60">
            {error ??
              (connected ? 'Почніть показ на пульті — слова з’являться тут.' : 'Підключення…')}
          </div>
          <div className="text-sm text-white/40">
            Двічі клацніть або натисніть F — на весь екран
          </div>
        </div>
      )}
    </div>
  );
}

export default function StagePage() {
  return (
    <Suspense>
      <Stage />
    </Suspense>
  );
}
