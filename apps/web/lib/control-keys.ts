/**
 * Гарячі клавіші пульта (розділ 11.4). Літери визначаються за фізичною клавішею
 * (event.code), тож працюють і в українській розкладці.
 */
import type { LiveItem, LiveMode } from '@ws/shared';

export type Command =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'nextItem' }
  | { type: 'prevItem' }
  | { type: 'toggle'; mode: Exclude<LiveMode, 'SLIDE'> }
  | { type: 'chorus' }
  | { type: 'verse'; n: number }
  | { type: 'escape' }
  | { type: 'search' }
  /** Відео: пуск/пауза, перемотування на ±10 с, звук. */
  | { type: 'videoToggle' }
  | { type: 'videoSeek'; delta: number }
  | { type: 'videoMute' }
  /** Музика: пуск/пауза, плавна зупинка. */
  | { type: 'audioToggle' }
  | { type: 'audioStop' }
  /** Розмір тексту на екрані: крок ±10 %, 0 — як у темі. */
  | { type: 'zoom'; delta: number };

export type KeyInfo = {
  code: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
};

export function keyToCommand(e: KeyInfo): Command | null {
  if (e.ctrlKey || e.metaKey) return e.code === 'KeyK' ? { type: 'search' } : null;
  if (e.altKey) return null;

  switch (e.code) {
    case 'ArrowRight':
    case 'Space':
    case 'PageDown':
      return { type: 'next' };
    case 'ArrowLeft':
    case 'PageUp':
      return { type: 'prev' };
    case 'ArrowDown':
      return { type: 'nextItem' };
    case 'ArrowUp':
      return { type: 'prevItem' };
    case 'KeyB':
      return { type: 'toggle', mode: 'BLACK' };
    case 'KeyL':
      return { type: 'toggle', mode: 'LOGO' };
    case 'KeyI':
      return { type: 'toggle', mode: 'SPLASH' };
    case 'KeyX':
      return { type: 'toggle', mode: 'CLEAR_TEXT' };
    case 'KeyC':
      return { type: 'chorus' };
    case 'Escape':
      return { type: 'escape' };
    case 'KeyK':
      return { type: 'videoToggle' };
    case 'BracketLeft':
      return { type: 'videoSeek', delta: -10 };
    case 'BracketRight':
      return { type: 'videoSeek', delta: 10 };
    case 'KeyP':
      return { type: 'audioToggle' };
    case 'KeyS':
      return { type: 'audioStop' };
    case 'KeyM':
      return { type: 'videoMute' };
    case 'Equal':
    case 'NumpadAdd':
      return { type: 'zoom', delta: 0.1 };
    case 'Minus':
    case 'NumpadSubtract':
      return { type: 'zoom', delta: -0.1 };
    case 'Digit0':
    case 'Numpad0':
      return { type: 'zoom', delta: 0 };
  }
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  return digit ? { type: 'verse', n: Number(digit[1]) } : null;
}

/** Чи вводить користувач текст (тоді гарячі клавіші не спрацьовують). */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

type Jump = { kind: 'chorus' } | { kind: 'verse'; n: number };

/**
 * Слайд, на який веде «C» (приспів) або «1…9» (куплет N):
 * перший слайд відповідної секції після поточного, а якщо далі її немає — перший у пісні.
 */
export function findSectionSlide(item: LiveItem, currentIndex: number, jump: Jump): number | null {
  const matches = (code: string) =>
    jump.kind === 'chorus' ? /^C\d*$/.test(code) : code === `V${jump.n}`;
  const starts = item.slides.flatMap((slide, index) =>
    slide.kind === 'lyrics' && slide.isFirstOfSection && matches(slide.sectionCode) ? [index] : [],
  );
  if (starts.length === 0) return null;
  return starts.find((index) => index > currentIndex) ?? starts[0]!;
}

/** Унікальні секції елемента — для кнопок «Швидкі секції». */
export function quickSections(
  item: LiveItem,
): Array<{ code: string; label: string; index: number }> {
  const seen = new Set<string>();
  const result: Array<{ code: string; label: string; index: number }> = [];
  item.slides.forEach((slide, index) => {
    if (slide.kind !== 'lyrics' || !slide.isFirstOfSection || seen.has(slide.sectionCode)) return;
    seen.add(slide.sectionCode);
    result.push({ code: slide.sectionCode, label: slide.sectionLabel, index });
  });
  return result;
}
