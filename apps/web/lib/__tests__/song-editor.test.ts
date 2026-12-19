import { describe, expect, it } from 'vitest';
import { SongCreateZ } from '@ws/shared';
import {
  addSection,
  appendToOrder,
  fromSong,
  mergeWithNext,
  moveInOrder,
  moveSection,
  numbering,
  previewDeck,
  removeFromOrder,
  removeSection,
  resplitAll,
  setSectionLabel,
  setSectionText,
  setSectionType,
  splitSectionAt,
  toPayload,
  type SourceSong,
} from '../song-editor';

const source: SourceSong = {
  title: 'Пісня',
  author: 'Автор',
  key: null,
  sections: [
    {
      code: 'V1',
      type: 'VERSE',
      label: 'Куплет 1',
      lines: ['a', 'b', 'c', 'd'],
      slides: [
        ['a', 'b'],
        ['c', 'd'],
      ],
    },
    { code: 'C', type: 'CHORUS', label: 'Приспів', lines: ['x', 'y'], slides: [['x', 'y']] },
    { code: 'V2', type: 'VERSE', label: 'Мій куплет', lines: ['e'], slides: [['e']] },
  ],
  order: ['V1', 'C', 'V2', 'C', 'ZZ'],
};

describe('fromSong / toPayload', () => {
  it('перетворює пісню в стан редактора', () => {
    const song = fromSong(source);
    expect(song.sections.map((s) => s.text)).toEqual(['a\nb\n\nc\nd', 'x\ny', 'e']);
    expect(song.order.map((o) => o.uid)).toEqual(['V1', 'C', 'V2', 'C']); // невідомий код відкинуто
    expect(song.sections.map((s) => s.customLabel)).toEqual([false, false, true]);
    expect(new Set(song.order.map((o) => o.key)).size).toBe(4);
  });

  it('round-trip дає валідний payload з тими самими секціями та порядком', () => {
    const payload = toPayload(fromSong(source));
    expect(SongCreateZ.safeParse(payload).success).toBe(true);
    expect(payload.sections.map((s) => [s.code, s.label])).toEqual([
      ['V1', 'Куплет 1'],
      ['C', 'Приспів'],
      ['V2', 'Мій куплет'],
    ]);
    expect(payload.order).toEqual(['V1', 'C', 'V2', 'C']);
    expect(payload.sections[0]!.slides).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(payload.author).toBe('Автор');
    expect(payload.key).toBeNull();
  });

  it('відкидає порожні секції та перенумеровує коди', () => {
    let song = fromSong(source);
    song = setSectionText(song, 'V1', '   ');
    const payload = toPayload(song);
    expect(payload.sections.map((s) => s.code)).toEqual(['C', 'V1']);
    expect(payload.order).toEqual(['C', 'V1', 'C']);
  });

  it('розбирає теги через кому без повторів', () => {
    const payload = toPayload({ ...fromSong(source), tags: ' хвала, поклоніння ,, хвала ' });
    expect(payload.tags).toEqual(['хвала', 'поклоніння']);
  });

  it('зберігає вихідні рядки, доки слова не змінено', () => {
    const wrapped: SourceSong = {
      ...source,
      sections: [
        {
          code: 'V1',
          type: 'VERSE',
          label: 'Куплет 1',
          lines: ['довгий рядок пісні'],
          slides: [['довгий рядок', 'пісні']],
        },
      ],
      order: ['V1'],
    };
    expect(toPayload(fromSong(wrapped)).sections[0]!.lines).toEqual(['довгий рядок пісні']);
    const edited = setSectionText(fromSong(wrapped), 'V1', 'довгий рядок\nгімну');
    expect(toPayload(edited).sections[0]!.lines).toEqual(['довгий рядок', 'гімну']);
  });
});

describe('операції над секціями', () => {
  it('зміна типу перенумеровує коди й автоматичні назви', () => {
    const song = setSectionType(fromSong(source), 'C', 'VERSE');
    const auto = numbering(song.sections);
    expect([...auto.values()].map((v) => v.code)).toEqual(['V1', 'V2', 'V3']);
    expect(toPayload(song).sections.map((s) => s.label)).toEqual([
      'Куплет 1',
      'Куплет 2',
      'Мій куплет',
    ]);
  });

  it('власна назва зберігається; порожня повертає автоматичну', () => {
    let song = setSectionLabel(fromSong(source), 'C', 'Рефрен');
    expect(toPayload(song).sections[1]!.label).toBe('Рефрен');
    song = setSectionLabel(song, 'C', '  ');
    expect(toPayload(song).sections[1]!.label).toBe('Приспів');
  });

  it('додає секцію в кінець і в порядок', () => {
    const song = addSection(fromSong(source), 'BRIDGE');
    expect(song.sections).toHaveLength(4);
    expect(song.order.at(-1)!.uid).toBe(song.sections.at(-1)!.uid);
  });

  it('видаляє секцію разом з її входженнями в порядок', () => {
    const song = removeSection(fromSong(source), 'C');
    expect(song.sections.map((s) => s.uid)).toEqual(['V1', 'V2']);
    expect(song.order.map((o) => o.uid)).toEqual(['V1', 'V2']);
  });

  it('пересуває секцію, не виходячи за межі', () => {
    const song = fromSong(source);
    expect(moveSection(song, 'C', -1).sections.map((s) => s.uid)).toEqual(['C', 'V1', 'V2']);
    expect(moveSection(song, 'V1', -1)).toBe(song);
    expect(moveSection(song, 'V2', 1)).toBe(song);
  });

  it('зливає секцію з наступною', () => {
    const song = mergeWithNext(fromSong(source), 'V1');
    expect(song.sections.map((s) => s.uid)).toEqual(['V1', 'V2']);
    expect(song.sections[0]!.text).toBe('a\nb\n\nc\nd\n\nx\ny');
    expect(song.order.map((o) => o.uid)).toEqual(['V1', 'V2']);
  });

  it('розділяє секцію по рядку з курсором і вставляє нову в порядок', () => {
    const base = fromSong(source);
    const cursor = base.sections[0]!.text.indexOf('c') + 1; // курсор у рядку «c»
    const song = splitSectionAt(base, 'V1', cursor);
    expect(song.sections.map((s) => s.text).slice(0, 2)).toEqual(['a\nb', 'c\nd']);
    const added = song.sections[1]!.uid;
    expect(song.order.map((o) => o.uid)).toEqual(['V1', added, 'C', 'V2', 'C']);
  });

  it('не розділяє, якщо курсор у першому рядку', () => {
    const song = fromSong(source);
    expect(splitSectionAt(song, 'V1', 0)).toBe(song);
  });

  it('розбиває заново з новими обмеженнями', () => {
    const song = resplitAll(fromSong(source), { maxLines: 4, maxChars: 40 });
    expect(song.sections[0]!.text).toBe('a\nb\nc\nd');
    expect(resplitAll(song, { maxLines: 1, maxChars: 40 }).sections[0]!.text).toBe(
      'a\n\nb\n\nc\n\nd',
    );
  });
});

describe('порядок і прев’ю', () => {
  it('додає, прибирає і пересуває елементи порядку', () => {
    let song = appendToOrder(fromSong(source), 'V1');
    expect(song.order.map((o) => o.uid)).toEqual(['V1', 'C', 'V2', 'C', 'V1']);
    song = removeFromOrder(song, song.order[1]!.key);
    expect(song.order.map((o) => o.uid)).toEqual(['V1', 'V2', 'C', 'V1']);
    song = moveInOrder(song, 3, 0);
    expect(song.order.map((o) => o.uid)).toEqual(['V1', 'V1', 'V2', 'C']);
  });

  it('будує слайди в порядку виконання', () => {
    const deck = previewDeck(fromSong(source));
    expect(deck.map((s) => s.lines.join('/'))).toEqual(['a/b', 'c/d', 'x/y', 'e', 'x/y']);
    expect(deck[2]!.sectionLabel).toBe('Приспів');
  });
});
