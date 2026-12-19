import { describe, expect, it } from 'vitest';
import {
  currentSlide,
  normalizeLiveState,
  peekNext,
  reduceLive,
  resolveTheme,
} from '../live-reducer';
import { INITIAL_LIVE_STATE, type LiveDeck, type LiveSlide, type LiveState } from '../schemas/live';
import { youtubeId, youtubeStart } from '../schemas/jobs';
import { FALLBACK_THEME, type Theme } from '../schemas/theme';

const lyric = (text: string): LiveSlide => ({
  kind: 'lyrics',
  lines: [text],
  sectionCode: 'V1',
  sectionLabel: 'Куплет 1',
  isFirstOfSection: true,
});

const theme = (id: string): Theme => ({ ...FALLBACK_THEME, id, name: id });

const deck: LiveDeck = {
  setlistId: 's1',
  name: 'Неділя',
  items: [
    {
      id: 'A',
      type: 'SONG',
      title: 'A',
      subtitle: null,
      themeId: null,
      slides: [lyric('a1'), lyric('a2'), lyric('a3')],
    },
    {
      id: 'B',
      type: 'TEXT',
      title: 'B',
      subtitle: null,
      themeId: 't2',
      slides: [{ kind: 'text', lines: ['b1'] }],
    },
    { id: 'E', type: 'SONG', title: 'порожня', subtitle: null, themeId: null, slides: [] },
    {
      id: 'D',
      type: 'SONG',
      title: 'D',
      subtitle: null,
      themeId: null,
      slides: [lyric('d1'), lyric('d2')],
    },
  ],
  themes: { t1: theme('t1'), t2: theme('t2'), t3: theme('t3') },
  defaultThemeId: 't1',
  logoUrl: null,
  builtAt: 0,
};

const at = (itemId: string | null, slideIndex = 0, extra: Partial<LiveState> = {}): LiveState => ({
  ...INITIAL_LIVE_STATE,
  setlistId: 's1',
  itemId,
  slideIndex,
  ...extra,
});

describe('reduceLive: goto', () => {
  it('переходить на слайд і збільшує версію', () => {
    const next = reduceLive(at('A', 0), deck, { type: 'goto', itemId: 'D', slideIndex: 1 });
    expect(next).toMatchObject({ itemId: 'D', slideIndex: 1, version: 1 });
  });

  it('обмежує slideIndex кількістю слайдів', () => {
    expect(
      reduceLive(at('A'), deck, { type: 'goto', itemId: 'A', slideIndex: 99 }).slideIndex,
    ).toBe(2);
    expect(
      reduceLive(at('A', 2), deck, { type: 'goto', itemId: 'A', slideIndex: -5 }).slideIndex,
    ).toBe(0);
  });

  it('клік по слайду знімає чорний екран', () => {
    const next = reduceLive(at('A', 0, { mode: 'BLACK' }), deck, {
      type: 'goto',
      itemId: 'A',
      slideIndex: 1,
    });
    expect(next.mode).toBe('SLIDE');
  });

  it('невідомий елемент не змінює стан', () => {
    const state = at('A', 1);
    expect(reduceLive(state, deck, { type: 'goto', itemId: 'ZZ', slideIndex: 0 })).toBe(state);
  });

  it('повторний перехід на той самий слайд не змінює версію', () => {
    const state = at('A', 1);
    expect(reduceLive(state, deck, { type: 'goto', itemId: 'A', slideIndex: 1 })).toBe(state);
  });
});

describe('reduceLive: next / prev', () => {
  it('next рухається всередині елемента', () => {
    expect(reduceLive(at('A', 0), deck, { type: 'next' })).toMatchObject({
      itemId: 'A',
      slideIndex: 1,
    });
  });

  it('next з останнього слайда переходить на наступний елемент', () => {
    expect(reduceLive(at('A', 2), deck, { type: 'next' })).toMatchObject({
      itemId: 'B',
      slideIndex: 0,
    });
  });

  it('next пропускає елементи без слайдів', () => {
    expect(reduceLive(at('B', 0), deck, { type: 'next' })).toMatchObject({
      itemId: 'D',
      slideIndex: 0,
    });
  });

  it('next у самому кінці нічого не змінює', () => {
    const state = at('D', 1);
    expect(reduceLive(state, deck, { type: 'next' })).toBe(state);
  });

  it('next без поточного елемента відкриває перший слайд', () => {
    expect(reduceLive(at(null), deck, { type: 'next' })).toMatchObject({
      itemId: 'A',
      slideIndex: 0,
    });
  });

  it('prev з першого слайда переходить на останній слайд попереднього елемента', () => {
    expect(reduceLive(at('D', 0), deck, { type: 'prev' })).toMatchObject({
      itemId: 'B',
      slideIndex: 0,
    });
    expect(reduceLive(at('B', 0), deck, { type: 'prev' })).toMatchObject({
      itemId: 'A',
      slideIndex: 2,
    });
  });

  it('prev на самому початку нічого не змінює', () => {
    const state = at('A', 0);
    expect(reduceLive(state, deck, { type: 'prev' })).toBe(state);
  });

  it('next під час чорного екрана показує наступний слайд', () => {
    const next = reduceLive(at('A', 0, { mode: 'BLACK' }), deck, { type: 'next' });
    expect(next).toMatchObject({ itemId: 'A', slideIndex: 1, mode: 'SLIDE' });
  });

  it('без деки навігація не працює', () => {
    const state = at('A', 0);
    expect(reduceLive(state, null, { type: 'next' })).toBe(state);
  });
});

describe('reduceLive: nextItem / prevItem', () => {
  it('переходить на перший слайд сусіднього елемента', () => {
    expect(reduceLive(at('A', 2), deck, { type: 'nextItem' })).toMatchObject({
      itemId: 'B',
      slideIndex: 0,
    });
    expect(reduceLive(at('D', 1), deck, { type: 'prevItem' })).toMatchObject({
      itemId: 'B',
      slideIndex: 0,
    });
  });

  it('на краях нічого не змінює', () => {
    const last = at('D', 0);
    expect(reduceLive(last, deck, { type: 'nextItem' })).toBe(last);
    const first = at('A', 1);
    expect(reduceLive(first, deck, { type: 'prevItem' })).toBe(first);
  });
});

describe('reduceLive: mode / theme', () => {
  it('змінює режим і версію', () => {
    expect(reduceLive(at('A'), deck, { type: 'mode', mode: 'BLACK' })).toMatchObject({
      mode: 'BLACK',
      version: 1,
    });
  });

  it('той самий режим не змінює стан', () => {
    const state = at('A');
    expect(reduceLive(state, deck, { type: 'mode', mode: 'SLIDE' })).toBe(state);
  });

  it('режим працює і без деки', () => {
    expect(reduceLive(at(null), null, { type: 'mode', mode: 'LOGO' }).mode).toBe('LOGO');
  });

  it('змінює глобальну тему, ігнорує невідому', () => {
    expect(reduceLive(at('A'), deck, { type: 'theme', themeId: 't3' }).themeId).toBe('t3');
    const state = at('A');
    expect(reduceLive(state, deck, { type: 'theme', themeId: 'nope' })).toBe(state);
    expect(
      reduceLive(at('A', 0, { themeId: 't3' }), deck, { type: 'theme', themeId: null }).themeId,
    ).toBeNull();
  });
});

describe('селектори', () => {
  it('currentSlide повертає елемент і слайд', () => {
    expect(currentSlide(at('A', 1), deck)).toMatchObject({
      itemIndex: 0,
      slide: { lines: ['a2'] },
    });
    expect(currentSlide(at(null), deck)).toBeNull();
    expect(currentSlide(at('A'), null)).toBeNull();
  });

  it('peekNext показує, що буде далі', () => {
    expect(peekNext(at('A', 2), deck)).toMatchObject({ itemId: 'B', slideIndex: 0 });
    expect(peekNext(at('D', 1), deck)).toBeNull();
  });

  it('resolveTheme: пульт → елемент → команда → запасна', () => {
    const itemB = deck.items[1]!;
    const itemA = deck.items[0]!;
    expect(resolveTheme(deck, at('B', 0, { themeId: 't3' }), itemB).id).toBe('t3');
    expect(resolveTheme(deck, at('B'), itemB).id).toBe('t2');
    expect(resolveTheme(deck, at('A'), itemA).id).toBe('t1');
    expect(resolveTheme({ ...deck, defaultThemeId: null, themes: {} }, at('A'), itemA).id).toBe(
      'fallback',
    );
    expect(resolveTheme(null, at('A'), null).id).toBe('fallback');
  });
});

describe('normalizeLiveState', () => {
  it('лишає коректний стан без змін', () => {
    const state = at('A', 1);
    expect(normalizeLiveState(state, deck)).toBe(state);
  });

  it('обрізає slideIndex, якщо слайдів стало менше', () => {
    expect(normalizeLiveState(at('B', 5), deck)).toMatchObject({
      itemId: 'B',
      slideIndex: 0,
      version: 1,
    });
  });

  it('якщо елемент зник — переходить на перший', () => {
    expect(normalizeLiveState(at('GONE', 2), deck)).toMatchObject({ itemId: 'A', slideIndex: 0 });
  });

  it('скидає тему, якої вже немає', () => {
    expect(normalizeLiveState(at('A', 0, { themeId: 'old' }), deck).themeId).toBeNull();
  });
});

describe('reduceLive: video', () => {
  it('перехід на слайд запускає відео з початку і зберігає гучність та швидкість', () => {
    const tuned = reduceLive(at('A', 0), deck, {
      type: 'video',
      patch: { volume: 0.4, rate: 1.5, loop: true },
    });
    const next = reduceLive(tuned, deck, { type: 'next' });
    expect(next.video).toMatchObject({
      playing: true,
      seekTo: 0,
      volume: 0.4,
      rate: 1.5,
      loop: true,
    });
    expect(next.video.seq).toBe(tuned.video.seq + 1);
  });

  it('пауза і гучність не перемотують (seq не змінюється)', () => {
    const state = at('A', 0);
    const paused = reduceLive(state, deck, { type: 'video', patch: { playing: false } });
    expect(paused.video).toMatchObject({ playing: false, seekTo: null, seq: state.video.seq });
    expect(paused.version).toBe(state.version + 1);
    const quiet = reduceLive(paused, deck, { type: 'video', patch: { volume: 0.2, muted: true } });
    expect(quiet.video).toMatchObject({
      playing: false,
      volume: 0.2,
      muted: true,
      seq: state.video.seq,
    });
  });

  it('перемотування збільшує seq, навіть на ту саму позицію', () => {
    const state = at('A', 0);
    const first = reduceLive(state, deck, { type: 'video', patch: { seekTo: 30 } });
    const again = reduceLive(first, deck, { type: 'video', patch: { seekTo: 30 } });
    expect(first.video).toMatchObject({ seekTo: 30, seq: state.video.seq + 1 });
    expect(again.video.seq).toBe(state.video.seq + 2);
  });

  it('порожня або незмінна дія не змінює стан', () => {
    const state = at('A', 0);
    expect(reduceLive(state, deck, { type: 'video', patch: {} })).toBe(state);
    expect(reduceLive(state, deck, { type: 'video', patch: { volume: state.video.volume } })).toBe(
      state,
    );
  });

  it('працює без деки (кеш порожній)', () => {
    expect(reduceLive(at(null), null, { type: 'video', patch: { muted: true } }).video.muted).toBe(
      true,
    );
  });
});

describe('музика', () => {
  const cue = (extra: object = {}) => ({
    mediaId: 'm',
    youtubeId: null,
    start: 5,
    end: null,
    volume: 1,
    loop: false,
    fadeIn: 0,
    fadeOut: 2,
    autoplay: true,
    span: 2,
    url: '/a.mp3',
    name: 'a',
    duration: 60,
    ...extra,
  });
  const item = (id: string, audio?: ReturnType<typeof cue>): LiveDeck['items'][number] => ({
    id,
    type: 'TEXT',
    title: id,
    subtitle: null,
    themeId: null,
    audio: audio ?? null,
    slides: [lyric('1'), lyric('2')],
  });
  const musicDeck: LiveDeck = {
    ...deck,
    items: [
      item('A'),
      item('B', cue()),
      { ...item('H'), type: 'HEADER', slides: [] },
      item('C'),
      item('D'),
      item('E', cue({ autoplay: false })),
    ],
  };
  const go = (state: LiveState, itemId: string, slideIndex = 0) =>
    reduceLive(state, musicDeck, { type: 'goto', itemId, slideIndex });
  const at = (id: string) => go(go(INITIAL_LIVE_STATE, 'A'), id);

  it('стартує на своєму пункті з початку обрізки', () => {
    expect(at('B').audio).toMatchObject({ itemId: 'B', playing: true, seekTo: 5 });
  });

  it('перемикання слайда не перезапускає музику', () => {
    const b = at('B');
    expect(go(b, 'B', 1).audio).toBe(b.audio);
  });

  it('грає далі на охоплених пунктах (розділ не рахується) і стихає за ними', () => {
    const b = at('B');
    expect(go(b, 'C').audio).toBe(b.audio);
    expect(go(b, 'D').audio).toMatchObject({ itemId: null, playing: false });
    expect(go(b, 'A').audio).toMatchObject({ itemId: null, playing: false });
  });

  it('без автостарту чекає команди пульта', () => {
    const e = at('E');
    expect(e.audio.itemId).toBeNull();
    const started = reduceLive(e, musicDeck, {
      type: 'audio',
      patch: { itemId: 'E', playing: true },
    });
    expect(started.audio).toMatchObject({ itemId: 'E', playing: true, seekTo: 5 });
  });

  it('пауза не перемотує; невідомий трек ігнорується', () => {
    const b = at('B');
    const paused = reduceLive(b, musicDeck, { type: 'audio', patch: { playing: false } });
    expect(paused.audio).toMatchObject({ playing: false, seekTo: null, seq: b.audio.seq });
    expect(reduceLive(b, musicDeck, { type: 'audio', patch: { itemId: 'A' } })).toBe(b);
  });

  it('видалена з програми музика вимикається; на розділ перейти не можна', () => {
    const b = at('B');
    const without = { ...musicDeck, items: [item('B')] };
    expect(normalizeLiveState(b, without).audio).toMatchObject({ itemId: null, playing: false });
    expect(go(b, 'H')).toBe(b);
  });
});

it('поточний пункт прибрали — показ стає на сусідній, а не на початок', () => {
  const state: LiveState = { ...INITIAL_LIVE_STATE, setlistId: 's1', itemId: 'B' };
  const without = { ...deck, items: deck.items.filter((i) => i.id !== 'B') };
  expect(normalizeLiveState(state, without, deck).itemId).toBe('D');
  const onlyA = { ...deck, items: deck.items.slice(0, 1) };
  expect(normalizeLiveState(state, onlyA, deck).itemId).toBe('A');
});

it('youtubeId: лише посилання на відео YouTube', () => {
  expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?si=x')).toBe('dQw4w9WgXcQ');
  expect(youtubeId('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=1')).toBe('dQw4w9WgXcQ');
  expect(youtubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  expect(youtubeId('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  expect(youtubeId('--exec=rm')).toBeNull();
});

it('youtubeStart: позначка часу з посилання', () => {
  expect(youtubeStart('https://www.youtube.com/watch?v=6q-GmrYOHL4&t=1566s')).toBe(1566);
  expect(youtubeStart('https://youtu.be/6q-GmrYOHL4?t=90')).toBe(90);
  expect(youtubeStart('https://youtu.be/6q-GmrYOHL4?t=1h2m3s')).toBe(3723);
  expect(youtubeStart('https://youtu.be/6q-GmrYOHL4')).toBe(0);
});
