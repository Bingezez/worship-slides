'use client';

/**
 * Вікна екранів (для всіх і для співаків), які відкрив пульт.
 *
 * Браузер не дає новому вікну самому розгорнутись на весь екран, але пульт може передати йому
 * це право зі свого кліку чи натискання клавіші (postMessage … delegate: 'fullscreen').
 * Одне натискання = одна дія: відкрити заблоковане вікно або розгорнути одне вікно.
 * Тому вікна відкриваються раз і лишаються відкритими, а кожне натискання на пульті доводить
 * наступне з них до повного екрана.
 */
import { useEffect, useState } from 'react';

export type ScreenKind = 'display' | 'stage';
export type ScreenState = 'closed' | 'open' | 'fullscreen';
type Known = { win: Window; fullscreen: boolean; wantFullscreen: boolean; seenAt: number };

const ALIVE_MS = 6000;
const known: Partial<Record<ScreenKind, Known>> = {};
/** Вікно, яке браузер заблокував як спливне: відкриємо з наступного натискання. */
let pendingOpen: (() => boolean) | null = null;
const lastAsked: Partial<Record<ScreenKind, number>> = {};

export function screenState(kind: ScreenKind): ScreenState {
  const k = known[kind];
  if (!k || k.win.closed || Date.now() - k.seenAt > ALIVE_MS) return 'closed';
  return k.fullscreen ? 'fullscreen' : 'open';
}

/** Вікно щойно відкрито з цієї сторінки. */
export function rememberWindow(kind: ScreenKind, win: Window): void {
  known[kind] = { win, fullscreen: false, wantFullscreen: true, seenAt: Date.now() };
}

export function setPendingOpen(open: (() => boolean) | null): void {
  pendingOpen = open;
}
export const hasPendingOpen = (): boolean => pendingOpen !== null;

/** Що зробить наступне натискання на пульті; null — усе готово. */
export function nextScreenStep(): 'open' | ScreenKind | null {
  if (pendingOpen) return 'open';
  for (const kind of ['display', 'stage'] as const) {
    if (screenState(kind) === 'open' && known[kind]!.wantFullscreen) return kind;
  }
  return null;
}

/** Використати поточне натискання на одну дію. Викликається після обробників сторінки. */
function spendGesture(): void {
  if (!navigator.userActivation?.isActive) return; // натискання вже витрачено (напр., на нове вікно)
  const step = nextScreenStep();
  if (!step) return;
  if (step === 'open') {
    const open = pendingOpen!;
    pendingOpen = null;
    if (!open()) pendingOpen = open;
    return;
  }
  if (Date.now() - (lastAsked[step] ?? 0) < 1200) return;
  lastAsked[step] = Date.now();
  try {
    known[step]!.win.postMessage({ ws: 'fullscreen' }, {
      targetOrigin: window.location.origin,
      delegate: 'fullscreen',
    } as WindowPostMessageOptions);
  } catch {
    // браузер не вміє передавати право — лишається клік у самому вікні екрана
  }
}

/** Підключити на сторінках пульта: слухає вікна екранів і натискання. */
export function useScreenWindowsHost(): void {
  useEffect(() => {
    if (/^\/(display|stage|remote)\//.test(window.location.pathname)) return;
    const onMessage = (e: MessageEvent) => {
      const data = e.data as {
        ws?: string;
        kind?: ScreenKind;
        fullscreen?: boolean;
        wantFullscreen?: boolean;
      };
      if (e.origin !== window.location.origin || data?.ws !== 'screen' || !e.source) return;
      if (data.kind !== 'display' && data.kind !== 'stage') return;
      known[data.kind] = {
        win: e.source as Window,
        fullscreen: Boolean(data.fullscreen),
        wantFullscreen: Boolean(data.wantFullscreen),
        seenAt: Date.now(),
      };
    };
    window.addEventListener('message', onMessage);
    // фаза спливання: спершу свої обробники сторінки, потім — ми
    window.addEventListener('click', spendGesture);
    window.addEventListener('keydown', spendGesture);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('click', spendGesture);
      window.removeEventListener('keydown', spendGesture);
    };
  }, []);
}

/** Стан вікон екранів для інтерфейсу (оновлюється щосекунди). */
export function useScreenStates(): {
  display: ScreenState;
  stage: ScreenState;
  next: ReturnType<typeof nextScreenStep>;
} {
  const read = () => ({
    display: screenState('display'),
    stage: screenState('stage'),
    next: nextScreenStep(),
  });
  const [state, setState] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => {
      const now = read();
      setState((prev) =>
        prev.display === now.display && prev.stage === now.stage && prev.next === now.next
          ? prev
          : now,
      );
    }, 700);
    return () => clearInterval(timer);
  }, []);
  return state;
}
