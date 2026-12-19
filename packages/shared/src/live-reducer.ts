import type { AudioPatch, AudioPlayback } from './schemas/audio';
import type {
  LiveDeck,
  LiveItem,
  LiveMode,
  LiveSlide,
  LiveState,
  VideoPatch,
} from './schemas/live';
import { TEXT_SCALE_MAX, TEXT_SCALE_MIN } from './schemas/live';
import { applyItemStyle, FALLBACK_THEME, type Theme } from './schemas/theme';

export type LiveAction =
  | { type: 'goto'; itemId: string; slideIndex: number }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'nextItem' }
  | { type: 'prevItem' }
  | { type: 'mode'; mode: LiveMode }
  | { type: 'theme'; themeId: string | null }
  | { type: 'video'; patch: VideoPatch }
  | { type: 'audio'; patch: AudioPatch }
  /** Масштаб тексту на екрані (0.5–2); null/1 = як у темі. */
  | { type: 'textScale'; value: number };

/** Масштаб у межах і з кроком 0.05, щоб ±10 % давали «рівні» значення. */
export function clampTextScale(value: number): number {
  const rounded = Math.round(value * 20) / 20;
  return Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, rounded));
}

type Position = { itemId: string; slideIndex: number };

function itemIndexOf(deck: LiveDeck, itemId: string | null): number {
  return itemId === null ? -1 : deck.items.findIndex((i) => i.id === itemId);
}

/** Найближчий елемент зі слайдами в заданому напрямку. */
function neighbour(deck: LiveDeck, from: number, step: 1 | -1): number {
  for (let i = from + step; i >= 0 && i < deck.items.length; i += step) {
    if (deck.items[i]!.slides.length > 0) return i;
  }
  return -1;
}

function move(state: LiveState, deck: LiveDeck, step: 1 | -1): Position | null {
  const index = itemIndexOf(deck, state.itemId);
  if (index === -1) {
    const first = neighbour(deck, -1, 1);
    return first === -1 ? null : { itemId: deck.items[first]!.id, slideIndex: 0 };
  }
  const item = deck.items[index]!;
  const target = state.slideIndex + step;
  if (target >= 0 && target < item.slides.length) return { itemId: item.id, slideIndex: target };

  const next = neighbour(deck, index, step);
  if (next === -1) return null;
  const nextItem = deck.items[next]!;
  return { itemId: nextItem.id, slideIndex: step === 1 ? 0 : nextItem.slides.length - 1 };
}

function moveItem(state: LiveState, deck: LiveDeck, step: 1 | -1): Position | null {
  const index = itemIndexOf(deck, state.itemId);
  const next = neighbour(deck, index === -1 && step === -1 ? deck.items.length : index, step);
  return next === -1 ? null : { itemId: deck.items[next]!.id, slideIndex: 0 };
}

/** Чи звучить музика пункту cueId, коли на екрані пункт itemId (розділи не рахуються). */
export function audioCovers(deck: LiveDeck, cueId: string, itemId: string): boolean {
  const items = deck.items.filter((i) => i.type !== 'HEADER');
  const from = items.findIndex((i) => i.id === cueId);
  const at = items.findIndex((i) => i.id === itemId);
  const cue = items[from]?.audio;
  if (!cue || at < from) return false;
  return cue.span === null || at < from + cue.span;
}

/** Що стає з музикою, коли показ переходить на пункт itemId. */
export function audioOnEnter(
  audio: AudioPlayback,
  deck: LiveDeck,
  itemId: string | null,
): AudioPlayback {
  const item = deck.items.find((i) => i.id === itemId);
  if (item?.audio?.autoplay && audio.itemId !== item.id) {
    return {
      ...audio,
      itemId: item.id,
      playing: true,
      seekTo: item.audio.start,
      seq: audio.seq + 1,
    };
  }
  if (audio.itemId && itemId && !audioCovers(deck, audio.itemId, itemId)) {
    return { ...audio, itemId: null, playing: false, seekTo: null };
  }
  return audio;
}

function patchAudio(state: LiveState, deck: LiveDeck | null, patch: AudioPatch): LiveState {
  const current = state.audio;
  const itemId = patch.itemId === undefined ? current.itemId : patch.itemId;
  const cue = itemId ? deck?.items.find((i) => i.id === itemId)?.audio : null;
  if (itemId && !cue) return state;
  const switched = itemId !== current.itemId;
  const seekTo = patch.seekTo ?? (switched && cue ? cue.start : null);
  const next: AudioPlayback = {
    ...current,
    itemId,
    playing: itemId ? (patch.playing ?? current.playing) : false,
    volume: patch.volume ?? current.volume,
    seekTo,
    seq: seekTo === null ? current.seq : current.seq + 1,
  };
  const changed =
    seekTo !== null ||
    switched ||
    next.playing !== current.playing ||
    next.volume !== current.volume;
  return changed ? { ...state, audio: next, version: state.version + 1 } : state;
}

function show(state: LiveState, deck: LiveDeck, pos: Position | null): LiveState {
  if (!pos) return state;
  if (
    pos.itemId === state.itemId &&
    pos.slideIndex === state.slideIndex &&
    state.mode === 'SLIDE'
  ) {
    return state;
  }
  // Новий слайд: відео (якщо це воно) стартує з початку; гучність, швидкість і повтор зберігаються.
  const video = { ...state.video, playing: true, seekTo: 0, seq: state.video.seq + 1 };
  const audio =
    pos.itemId === state.itemId ? state.audio : audioOnEnter(state.audio, deck, pos.itemId);
  return { ...state, ...pos, mode: 'SLIDE', video, audio, version: state.version + 1 };
}

function patchVideo(state: LiveState, patch: VideoPatch): LiveState {
  const current = state.video;
  const seeking = patch.seekTo !== undefined && patch.seekTo !== null;
  const next = {
    ...current,
    ...patch,
    // без явного перемотування попередня позиція не повторюється
    seekTo: seeking ? patch.seekTo! : null,
    seq: seeking ? current.seq + 1 : current.seq,
  };
  const changed =
    seeking ||
    next.playing !== current.playing ||
    next.volume !== current.volume ||
    next.muted !== current.muted ||
    next.rate !== current.rate ||
    next.loop !== current.loop;
  return changed ? { ...state, video: next, version: state.version + 1 } : state;
}

/**
 * Чиста функція переходів стану показу. Одна логіка для сервера (джерело правди)
 * і для пульта (оптимістичне оновлення та офлайн-фолбек через BroadcastChannel).
 * Якщо дія нічого не змінює — повертається той самий об'єкт.
 */
export function reduceLive(state: LiveState, deck: LiveDeck | null, action: LiveAction): LiveState {
  switch (action.type) {
    case 'mode':
      return action.mode === state.mode
        ? state
        : { ...state, mode: action.mode, version: state.version + 1 };

    case 'video':
      return patchVideo(state, action.patch);

    case 'audio':
      return patchAudio(state, deck, action.patch);

    case 'textScale': {
      const value = Number.isFinite(action.value) ? clampTextScale(action.value) : 1;
      return value === state.textScale
        ? state
        : { ...state, textScale: value, version: state.version + 1 };
    }

    case 'theme': {
      if (action.themeId === state.themeId) return state;
      if (action.themeId !== null && !deck?.themes[action.themeId]) return state;
      return { ...state, themeId: action.themeId, version: state.version + 1 };
    }

    case 'goto': {
      if (!deck) return state;
      const item = deck.items.find((i) => i.id === action.itemId);
      if (!item || item.type === 'HEADER') return state;
      const max = Math.max(0, item.slides.length - 1);
      const slideIndex = Math.min(Math.max(0, Math.trunc(action.slideIndex)), max);
      return show(state, deck, { itemId: item.id, slideIndex });
    }

    case 'next':
      return deck ? show(state, deck, move(state, deck, 1)) : state;
    case 'prev':
      return deck ? show(state, deck, move(state, deck, -1)) : state;
    case 'nextItem':
      return deck ? show(state, deck, moveItem(state, deck, 1)) : state;
    case 'prevItem':
      return deck ? show(state, deck, moveItem(state, deck, -1)) : state;
  }
}

/** Приводить стан у відповідність до (можливо зміненої) деки. */
export function normalizeLiveState(
  state: LiveState,
  deck: LiveDeck | null,
  /** Дека до зміни: якщо поточний пункт зник, показ стає на його сусіда, а не на початок. */
  previous: LiveDeck | null = null,
): LiveState {
  if (!deck) return state;
  let { itemId, slideIndex, themeId } = state;

  const item = deck.items.find((i) => i.id === itemId);
  if (!item) {
    const shown = new Set(deck.items.filter((i) => i.slides.length > 0).map((i) => i.id));
    const old = previous?.items ?? [];
    const at = old.findIndex((i) => i.id === itemId);
    const next =
      at === -1
        ? undefined
        : (old.slice(at).find((i) => shown.has(i.id)) ??
          old.slice(0, at).findLast((i) => shown.has(i.id)));
    itemId = next?.id ?? deck.items.find((i) => i.slides.length > 0)?.id ?? null;
    slideIndex = 0;
  } else {
    slideIndex = Math.min(slideIndex, Math.max(0, item.slides.length - 1));
  }
  if (themeId !== null && !deck.themes[themeId]) themeId = null;
  // Музику прибрали з програми — вона згасає; сама по собі зміна деки нічого не запускає.
  let { audio } = state;
  const cueItem = audio.itemId ? deck.items.find((i) => i.id === audio.itemId) : null;
  if (audio.itemId && !cueItem?.audio) {
    audio = { ...audio, itemId: null, playing: false, seekTo: null };
  }

  if (
    itemId === state.itemId &&
    slideIndex === state.slideIndex &&
    themeId === state.themeId &&
    audio === state.audio
  ) {
    return state;
  }
  return { ...state, itemId, slideIndex, themeId, audio, version: state.version + 1 };
}

/** Номер пункту, як у програмі: розділи і вступ не рахуються. '' — без номера. */
export function itemNumber(deck: LiveDeck | null, itemId: string): string {
  const items = deck?.items.filter((i) => i.type !== 'HEADER' && !i.id.startsWith('start:')) ?? [];
  const at = items.findIndex((i) => i.id === itemId);
  return at === -1 ? '' : `${at + 1}. `;
}

export type CurrentSlide = { item: LiveItem; itemIndex: number; slide: LiveSlide };

export function currentSlide(state: LiveState, deck: LiveDeck | null): CurrentSlide | null {
  if (!deck) return null;
  const itemIndex = itemIndexOf(deck, state.itemId);
  const item = deck.items[itemIndex];
  const slide = item?.slides[state.slideIndex];
  return item && slide ? { item, itemIndex, slide } : null;
}

/** Що буде показано після натискання «далі» (для прев'ю «ДАЛІ» на пульті). */
export function peekNext(
  state: LiveState,
  deck: LiveDeck | null,
): (Position & CurrentSlide) | null {
  if (!deck) return null;
  const pos = move(state, deck, 1);
  if (!pos) return null;
  const current = currentSlide({ ...state, ...pos }, deck);
  return current ? { ...pos, ...current } : null;
}

/**
 * Пріоритет теми: вибрана на пульті → тема елемента (елемент → пісня) → тема команди.
 * Масштаб тексту з пульта (`state.textScale`) застосовується до розміру шрифту.
 */
export function resolveTheme(
  deck: LiveDeck | null,
  state: Pick<LiveState, 'themeId'> & Partial<Pick<LiveState, 'textScale'>>,
  item: (Pick<LiveItem, 'themeId'> & Partial<Pick<LiveItem, 'style'>>) | null,
): Theme {
  // Стиль елемента — поверх теми, але тема, вибрана на пульті для всього показу, має перевагу.
  const base = baseTheme(deck, state.themeId, item);
  const theme =
    state.themeId && deck?.themes[state.themeId] ? base : applyItemStyle(base, item?.style);
  const scale = state.textScale ?? 1;
  return scale === 1 ? theme : { ...theme, fontSize: Math.round(theme.fontSize * scale) };
}

function baseTheme(
  deck: LiveDeck | null,
  stateThemeId: string | null,
  item: Pick<LiveItem, 'themeId'> | null,
): Theme {
  if (!deck) return FALLBACK_THEME;
  const candidates = [stateThemeId, item?.themeId, deck.defaultThemeId];
  for (const id of candidates) {
    if (id && deck.themes[id]) return deck.themes[id];
  }
  return FALLBACK_THEME;
}
