'use client';

/** Повноекранний показ для вікон екрана (для всіх і для співаків). */
import { useEffect, useState } from 'react';
import { fullscreenTarget, hasSecondScreen, windowManagementPermission } from './display-window';

/** Вікно вже на весь екран (через API або як повноекранне вікно браузера). */
export function isFullscreen(): boolean {
  return document.fullscreenElement !== null || matchMedia('(display-mode: fullscreen)').matches;
}

/**
 * На весь екран — на тому моніторі, для якого вікно відкрили (його координати передано в адресі).
 * @param fallbackToOther без координат в адресі: розгорнути на іншому моніторі, якщо він є.
 */
export async function enterFullscreen(fallbackToOther: boolean): Promise<boolean> {
  if (isFullscreen()) return true;
  const target = await fullscreenTarget(fallbackToOther);
  try {
    await document.documentElement.requestFullscreen(
      target ? ({ screen: target } as FullscreenOptions) : undefined,
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Вікно, відкрите пультом, успадковує «клік», яким його відкрили, але браузер передає його
 * з невеликою затримкою після завантаження — тому чекаємо на активацію (до deadlineMs) і лише
 * тоді розгортаємо. Без дозволу бачити екрани при двох моніторах не розгортаємо: вікно
 * відкрилося на тому ж екрані, що й пульт, і закрило б його.
 */
async function enterWhenActivated(fallbackToOther: boolean, deadlineMs = 3000): Promise<boolean> {
  if ((await windowManagementPermission()) === 'prompt' && hasSecondScreen()) return false;
  const started = performance.now();
  for (;;) {
    if (isFullscreen()) return true;
    const activation = navigator.userActivation;
    if ((!activation || activation.isActive) && (await enterFullscreen(fallbackToOther)))
      return true;
    if (performance.now() - started > deadlineMs) return false;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export function toggleFullscreen(fallbackToOther: boolean): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void enterFullscreen(fallbackToOther);
}

/** ?fs=1 — вікно відкрив пульт: розгортаємо самі, а якщо не вийшло — просимо один клік. */
export function useAutoFullscreen(want: boolean, fallbackToOther: boolean) {
  const [needsClick, setNeedsClick] = useState(false);
  // Два екрани, а дозволу бачити їх ще немає: підказуємо натиснути «Дозволити» на пульті.
  const [needsPermission, setNeedsPermission] = useState(false);

  useEffect(() => {
    if (!want) return;
    let done = false;
    const onChange = () => {
      if (isFullscreen()) {
        done = true;
        setNeedsClick(false);
      }
    };
    void enterWhenActivated(fallbackToOther).then((ok) => {
      if (!ok && !done) setNeedsClick(true);
    });
    void windowManagementPermission().then((p) => {
      setNeedsPermission(p === 'prompt' && hasSecondScreen());
    });
    const onGesture = () => {
      if (!done) void enterFullscreen(fallbackToOther);
    };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('pointerdown', onGesture);
    window.addEventListener('keydown', onGesture);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [want, fallbackToOther]);

  return { needsClick, needsPermission };
}

/** Не даємо комп'ютеру заснути, поки вікно екрана відкрите. */
export function useWakeLock(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        ?.request('screen')
        .then((l) => (lock = l))
        .catch(() => undefined);
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, []);
}

/**
 * Зв'язок вікна екрана з пультом, який його відкрив: вікно повідомляє, що воно є і чи розгорнуте,
 * а пульт зі свого натискання передає право розгорнутись (delegate: 'fullscreen').
 */
export function useOpenerLink(
  kind: 'display' | 'stage',
  wantFullscreen: boolean,
  fallbackToOther: boolean,
): void {
  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener) return;
    const hello = () => {
      try {
        opener.postMessage(
          { ws: 'screen', kind, fullscreen: isFullscreen(), wantFullscreen },
          window.location.origin,
        );
      } catch {
        // пульт закрито або він на іншій адресі
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== opener) return;
      if ((e.data as { ws?: string })?.ws !== 'fullscreen') return;
      void enterFullscreen(fallbackToOther).then(hello);
    };
    hello();
    const timer = setInterval(hello, 2000);
    window.addEventListener('message', onMessage);
    document.addEventListener('fullscreenchange', hello);
    return () => {
      clearInterval(timer);
      window.removeEventListener('message', onMessage);
      document.removeEventListener('fullscreenchange', hello);
    };
  }, [kind, wantFullscreen, fallbackToOther]);
}
