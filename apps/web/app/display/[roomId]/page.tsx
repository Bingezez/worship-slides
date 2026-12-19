'use client';

/** ЕКРАН проектора: фулскрін, без UI. Лише приймає стан, команд не відправляє (розділ 13.2). */
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { currentSlide, resolveTheme } from '@ws/shared';
import { DeckAudio } from '@/components/audio/DeckAudio';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { isTyping, keyToCommand } from '@/lib/control-keys';
import {
  enterFullscreen,
  toggleFullscreen,
  useAutoFullscreen,
  useOpenerLink,
  useWakeLock,
} from '@/lib/fullscreen';
import { useLiveRoom } from '@/lib/live';

function Display() {
  const { roomId } = useParams<{ roomId: string }>();
  // ?transparent=1 — без фону, для OBS (browser source).
  const search = useSearchParams();
  const transparent = search.get('transparent') === '1';
  // ?fs=1 — вікно відкрив пульт: показ має бути на весь екран без рамок.
  const wantFullscreen = search.get('fs') === '1';
  const { needsClick, needsPermission } = useAutoFullscreen(wantFullscreen, true);
  useOpenerLink('display', wantFullscreen, true);
  const { state, deck, error, connected, reportProgress, reportAudio, forwardKey } = useLiveRoom(
    roomId,
    'display',
  );
  const current = currentSlide(state, deck);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyF') return toggleFullscreen(true);
      // Клікер «дивиться» в це вікно, бо воно має фокус: передаємо клавішу пульту.
      if (isTyping(e.target) || !keyToCommand(e)) return;
      e.preventDefault();
      forwardKey({ code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [forwardKey]);

  useWakeLock();

  useEffect(() => {
    if (!transparent) return;
    document.body.style.background = 'transparent';
    return () => {
      document.body.style.background = '';
    };
  }, [transparent]);

  return (
    <div
      className="fixed inset-0 cursor-none overflow-hidden"
      style={{ background: transparent ? 'transparent' : '#000' }}
      onDoubleClick={() => toggleFullscreen(true)}
    >
      <SlideRenderer
        mode="display"
        slide={current?.slide ?? null}
        theme={resolveTheme(deck, state, current?.item ?? null)}
        liveMode={state.mode}
        logoUrl={deck?.logoUrl}
        splashUrl={deck?.splashUrl}
        transparent={transparent}
        video={state.video}
        onVideoProgress={reportProgress}
      />
      {/* OBS-вікно без фону мовчить, щоб музика не звучала двічі; ?sound=1 вмикає її там. */}
      {(!transparent || search.get('sound') === '1') && (
        <DeckAudio roomCode={roomId} state={state} deck={deck} onProgress={reportAudio} />
      )}
      {needsClick && (
        <button
          type="button"
          onClick={() => void enterFullscreen(true)}
          className="absolute inset-0 z-10 flex cursor-pointer flex-col items-center justify-center gap-3 bg-black/75 text-center text-white"
        >
          <span className="text-4xl font-bold">Клацніть — показ розгорнеться на весь екран</span>
          <span className="text-lg text-white/70">
            {needsPermission
              ? 'Спершу натисніть «Дозволити» у запиті на пульті — тоді наступного разу екран відкриється на проекторі сам'
              : 'або натисніть будь-яку клавішу на пульті'}
          </span>
        </button>
      )}
      {/* Підказка видна лише до першого підключення пульта — під час показу на екрані немає нічого зайвого. */}
      {!deck && !transparent && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center text-white">
          <div className="text-2xl font-semibold text-white/80">Екран Worship Slides</div>
          <div className="rounded-xl border border-white/20 px-6 py-3 font-mono text-5xl font-bold tracking-[0.3em]">
            {roomId.toUpperCase()}
          </div>
          <div className="max-w-md text-white/60">
            {error ??
              (connected ? 'Відкрийте сетліст на пульті — слайди з’являться тут.' : 'Підключення…')}
          </div>
          <div className="text-sm text-white/40">
            Двічі клацніть або натисніть F — на весь екран
          </div>
        </div>
      )}
    </div>
  );
}

export default function DisplayPage() {
  return (
    <Suspense>
      <Display />
    </Suspense>
  );
}
