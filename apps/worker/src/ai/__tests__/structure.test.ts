import { describe, expect, it, vi } from 'vitest';
import type { ParsedSong } from '@ws/shared';
import { AiUnavailableError, type AiClient } from '../client';
import { aiSplitSections } from '../split';
import { structureSong, type Cache } from '../structure';

const TEXT = [
  'Куплет перший рядок',
  'Куплет другий рядок',
  '',
  'Алілуя, слава Тобі',
  'Алілуя, амінь',
].join('\n');

const good: ParsedSong = {
  title: 'Алілуя',
  author: null,
  key: null,
  language: 'uk',
  sections: [
    {
      code: 'V1',
      type: 'VERSE',
      label: 'Куплет 1',
      lines: ['Куплет перший рядок', 'Куплет другий рядок'],
    },
    { code: 'C', type: 'CHORUS', label: 'Приспів', lines: ['Алілуя, слава Тобі', 'Алілуя, амінь'] },
  ],
  order: ['V1', 'C'],
  confidence: 0.9,
  warnings: [],
};

function memoryCache(): Cache {
  const map = new Map<string, string>();
  return { get: async (k) => map.get(k) ?? null, set: async (k, v) => void map.set(k, v) };
}

function fakeAi(...answers: Array<unknown | Error>): AiClient & { json: ReturnType<typeof vi.fn> } {
  const json = vi.fn(async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return { data: next, raw: JSON.stringify(next) };
  });
  return { provider: 'anthropic', model: 'test-model', json } as never;
}

describe('structureSong', () => {
  it('без ШІ використовує евристичний парсер', async () => {
    const { song, usedAi } = await structureSong({ ai: null, cache: memoryCache() }, TEXT, {
      title: 'Т',
    });
    expect(usedAi).toBe(false);
    expect(song.sections).toHaveLength(2);
  });

  it('повертає розмітку ШІ й кешує її за хешем тексту', async () => {
    const ai = fakeAi(good);
    const cache = memoryCache();
    const first = await structureSong({ ai, cache }, TEXT, {});
    const second = await structureSong({ ai, cache }, TEXT, {});
    expect(first.usedAi).toBe(true);
    expect(first.song.order).toEqual(['V1', 'C']);
    expect(second.song).toEqual(first.song);
    expect(ai.json).toHaveBeenCalledTimes(1);
  });

  it('якщо відповідь невалідна — один retry з текстом помилки', async () => {
    const ai = fakeAi({ ...good, sections: [], order: [] }, good);
    const { song, usedAi } = await structureSong({ ai, cache: memoryCache() }, TEXT, {});
    expect(usedAi).toBe(true);
    expect(song.sections).toHaveLength(2);
    expect(ai.json).toHaveBeenCalledTimes(2);
    const retryMessages = ai.json.mock.calls[1]![0].messages;
    expect(retryMessages).toHaveLength(3);
    expect(retryMessages[2].content).toMatch(/не пройшла перевірку/);
  });

  it('після двох невалідних відповідей переходить на евристику', async () => {
    const bad = { ...good, sections: [], order: [] };
    const ai = fakeAi(bad, bad);
    const { song, usedAi } = await structureSong({ ai, cache: memoryCache() }, TEXT, {
      title: 'Т',
    });
    expect(usedAi).toBe(false);
    expect(ai.json).toHaveBeenCalledTimes(2);
    expect(song.warnings.join(' ')).toMatch(/ШІ/);
  });

  it('якщо ШІ недоступний — евристика з попередженням, без кешу', async () => {
    const ai = fakeAi(new AiUnavailableError('Перевищено ліміт запитів до ШІ'));
    const cache = memoryCache();
    const { song, usedAi } = await structureSong({ ai, cache }, TEXT, { title: 'Т' });
    expect(usedAi).toBe(false);
    expect(song.warnings[0]).toMatch(/Перевищено ліміт/);
    const again = fakeAi(good);
    expect((await structureSong({ ai: again, cache }, TEXT, {})).usedAi).toBe(true);
  });

  it('попереджає, якщо ШІ змінив слова, і знижує впевненість', async () => {
    const altered: ParsedSong = {
      ...good,
      sections: [
        good.sections[0]!,
        { ...good.sections[1]!, lines: ['Алілуя, слава Богу', 'Алілуя, амінь'] },
      ],
    };
    const { song } = await structureSong({ ai: fakeAi(altered), cache: memoryCache() }, TEXT, {});
    expect(song.warnings.join(' ')).toMatch(/немає в оригіналі/);
    expect(song.confidence).toBeLessThanOrEqual(0.5);
  });

  it('виправляє порядок із невідомими кодами та дублікати кодів', async () => {
    const messy = {
      ...good,
      sections: [good.sections[0]!, { ...good.sections[1]!, code: 'V1' }],
      order: ['V1', 'ZZ', 'V1'],
    };
    const { song } = await structureSong({ ai: fakeAi(messy), cache: memoryCache() }, TEXT, {});
    const codes = song.sections.map((s) => s.code);
    expect(new Set(codes).size).toBe(2);
    expect(song.order.every((c) => codes.includes(c))).toBe(true);
  });

  it('бере назву з підказки, якщо ШІ її не знайшов', async () => {
    const { song } = await structureSong(
      { ai: fakeAi({ ...good, title: '  ' }), cache: memoryCache() },
      TEXT,
      { title: 'Зі сторінки', author: 'Автор' },
    );
    expect(song.title).toBe('Зі сторінки');
    expect(song.author).toBe('Автор');
  });
});

describe('aiSplitSections', () => {
  const sections = [
    { code: 'V1', lines: ['Дуже довгий рядок пісні який треба перенести на два', 'Короткий'] },
  ];
  const opts = { maxLines: 2, maxChars: 30 };

  it('приймає розбиття, якщо слова не змінено й обмеження дотримано', async () => {
    const slides = [['Дуже довгий рядок пісні', 'який треба перенести на два'], ['Короткий']];
    const result = await aiSplitSections(
      fakeAi({ sections: [{ code: 'V1', slides }] }),
      sections,
      opts,
    );
    expect(result.get('V1')).toEqual(slides);
  });

  it('відкидає розбиття зі зміненими словами', async () => {
    const slides = [['Дуже довгий рядок', 'який треба перенести'], ['Короткий']];
    const result = await aiSplitSections(
      fakeAi({ sections: [{ code: 'V1', slides }] }),
      sections,
      opts,
    );
    expect(result.has('V1')).toBe(false);
  });

  it('відкидає розбиття, що порушує maxLines', async () => {
    const slides = [['Дуже довгий рядок пісні', 'який треба перенести на два', 'Короткий']];
    const result = await aiSplitSections(
      fakeAi({ sections: [{ code: 'V1', slides }] }),
      sections,
      opts,
    );
    expect(result.has('V1')).toBe(false);
  });

  it('помилка ШІ не ламає імпорт', async () => {
    const result = await aiSplitSections(fakeAi(new AiUnavailableError('x')), sections, opts);
    expect(result.size).toBe(0);
  });
});
