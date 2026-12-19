import { describe, expect, it } from 'vitest';
import { buildDeck, type SongWithSections } from '../expand-order';

const song: SongWithSections = {
  order: ['V1', 'C', 'V2', 'C'],
  sections: [
    {
      code: 'V1',
      label: 'Куплет 1',
      lines: ['a', 'b', 'c', 'd'],
      slides: [
        ['a', 'b'],
        ['c', 'd'],
      ],
    },
    { code: 'C', label: 'Приспів', lines: ['x', 'y'], slides: [['x', 'y']] },
    { code: 'V2', label: 'Куплет 2', lines: ['e', 'f'], slides: [['e', 'f']] },
  ],
};

describe('buildDeck', () => {
  it('розгортає порядок у плоский список слайдів із повторами', () => {
    const deck = buildDeck(song);
    expect(deck.map((s) => s.sectionCode)).toEqual(['V1', 'V1', 'C', 'V2', 'C']);
    expect(deck.map((s) => s.index)).toEqual([0, 1, 2, 3, 4]);
    expect(deck.map((s) => s.isFirstOfSection)).toEqual([true, false, true, true, true]);
    expect(deck[2]).toMatchObject({ sectionLabel: 'Приспів', lines: ['x', 'y'] });
  });

  it('використовує orderOverride, якщо він непорожній', () => {
    const deck = buildDeck(song, ['C', 'V2']);
    expect(deck.map((s) => s.sectionCode)).toEqual(['C', 'V2']);
  });

  it('ігнорує порожній orderOverride', () => {
    expect(buildDeck(song, [])).toHaveLength(5);
  });

  it('пропускає невідомі коди секцій', () => {
    expect(buildDeck(song, ['V1', 'ZZ', 'C']).map((s) => s.sectionCode)).toEqual(['V1', 'V1', 'C']);
  });

  it('якщо порядок порожній, показує секції за позицією', () => {
    const deck = buildDeck({ ...song, order: [] });
    expect(deck.map((s) => s.sectionCode)).toEqual(['V1', 'V1', 'C', 'V2']);
  });

  it('розбиває секцію на льоту, якщо збереженого розбиття немає', () => {
    const deck = buildDeck(
      {
        order: ['V1'],
        sections: [
          { code: 'V1', label: 'Куплет 1', lines: ['a', 'b', 'c', 'd', 'e', 'f'], slides: [] },
        ],
      },
      undefined,
      { maxLines: 2, maxChars: 40 },
    );
    expect(deck.map((s) => s.lines)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e', 'f'],
    ]);
  });

  it('відкидає порожні слайди та порожні рядки зі збереженого розбиття', () => {
    const deck = buildDeck({
      order: ['V1'],
      sections: [{ code: 'V1', label: 'Куплет 1', lines: ['a'], slides: [['a', ''], [], ['b']] }],
    });
    expect(deck.map((s) => s.lines)).toEqual([['a'], ['b']]);
  });
});
