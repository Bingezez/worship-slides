import { describe, expect, it } from 'vitest';
import type { LiveItem, LiveSlide } from '@ws/shared';
import { findSectionSlide, keyToCommand, quickSections } from '../control-keys';

const lyric = (code: string, first: boolean): LiveSlide => ({
  kind: 'lyrics',
  lines: [code],
  sectionCode: code,
  sectionLabel: code,
  isFirstOfSection: first,
});

// V1 V1 C V2 C B C
const item: LiveItem = {
  id: 'i',
  type: 'SONG',
  title: 'T',
  subtitle: null,
  themeId: null,
  slides: [
    lyric('V1', true),
    lyric('V1', false),
    lyric('C', true),
    lyric('V2', true),
    lyric('C', true),
    lyric('B', true),
    lyric('C', true),
  ],
};

describe('keyToCommand', () => {
  it('клікер і стрілки', () => {
    for (const code of ['ArrowRight', 'Space', 'PageDown'])
      expect(keyToCommand({ code })).toEqual({ type: 'next' });
    for (const code of ['ArrowLeft', 'PageUp'])
      expect(keyToCommand({ code })).toEqual({ type: 'prev' });
    expect(keyToCommand({ code: 'ArrowDown' })).toEqual({ type: 'nextItem' });
    expect(keyToCommand({ code: 'ArrowUp' })).toEqual({ type: 'prevItem' });
  });

  it('режими екрана працюють за фізичною клавішею (будь-яка розкладка)', () => {
    expect(keyToCommand({ code: 'KeyB' })).toEqual({ type: 'toggle', mode: 'BLACK' });
    expect(keyToCommand({ code: 'KeyL' })).toEqual({ type: 'toggle', mode: 'LOGO' });
    expect(keyToCommand({ code: 'KeyX' })).toEqual({ type: 'toggle', mode: 'CLEAR_TEXT' });
    expect(keyToCommand({ code: 'Escape' })).toEqual({ type: 'escape' });
  });

  it('приспів, куплети 1…9, пошук', () => {
    expect(keyToCommand({ code: 'KeyC' })).toEqual({ type: 'chorus' });
    expect(keyToCommand({ code: 'Digit3' })).toEqual({ type: 'verse', n: 3 });
    expect(keyToCommand({ code: 'Numpad9' })).toEqual({ type: 'verse', n: 9 });
    expect(keyToCommand({ code: 'KeyK', ctrlKey: true })).toEqual({ type: 'search' });
    expect(keyToCommand({ code: 'KeyK', metaKey: true })).toEqual({ type: 'search' });
  });

  it('розмір тексту: + − 0', () => {
    expect(keyToCommand({ code: 'Equal' })).toEqual({ type: 'zoom', delta: 0.1 });
    expect(keyToCommand({ code: 'NumpadAdd' })).toEqual({ type: 'zoom', delta: 0.1 });
    expect(keyToCommand({ code: 'Minus' })).toEqual({ type: 'zoom', delta: -0.1 });
    expect(keyToCommand({ code: 'Digit0' })).toEqual({ type: 'zoom', delta: 0 });
    expect(keyToCommand({ code: 'Digit0', ctrlKey: true })).toBeNull();
  });

  it('керування відео: K, [ ], M', () => {
    expect(keyToCommand({ code: 'KeyK' })).toEqual({ type: 'videoToggle' });
    expect(keyToCommand({ code: 'BracketLeft' })).toEqual({ type: 'videoSeek', delta: -10 });
    expect(keyToCommand({ code: 'BracketRight' })).toEqual({ type: 'videoSeek', delta: 10 });
    expect(keyToCommand({ code: 'KeyM' })).toEqual({ type: 'videoMute' });
  });

  it('не перехоплює комбінації браузера', () => {
    expect(keyToCommand({ code: 'KeyB', ctrlKey: true })).toBeNull();
    expect(keyToCommand({ code: 'KeyL', metaKey: true })).toBeNull();
    expect(keyToCommand({ code: 'ArrowLeft', altKey: true })).toBeNull();
    expect(keyToCommand({ code: 'KeyQ' })).toBeNull();
  });
});

describe('findSectionSlide', () => {
  it('C веде до наступного приспіву, а з кінця — до першого', () => {
    expect(findSectionSlide(item, 0, { kind: 'chorus' })).toBe(2);
    expect(findSectionSlide(item, 2, { kind: 'chorus' })).toBe(4);
    expect(findSectionSlide(item, 6, { kind: 'chorus' })).toBe(2);
  });

  it('цифра веде до куплета N', () => {
    expect(findSectionSlide(item, 5, { kind: 'verse', n: 1 })).toBe(0);
    expect(findSectionSlide(item, 0, { kind: 'verse', n: 2 })).toBe(3);
    expect(findSectionSlide(item, 0, { kind: 'verse', n: 7 })).toBeNull();
  });

  it('передприспів (PC) не вважається приспівом', () => {
    const pc: LiveItem = { ...item, slides: [lyric('PC', true), lyric('V1', true)] };
    expect(findSectionSlide(pc, 1, { kind: 'chorus' })).toBeNull();
  });
});

describe('quickSections', () => {
  it('повертає унікальні секції з індексом першого слайда', () => {
    expect(quickSections(item).map((s) => [s.code, s.index])).toEqual([
      ['V1', 0],
      ['C', 2],
      ['V2', 3],
      ['B', 5],
    ]);
  });
});
