import { describe, expect, it } from 'vitest';
import { BIBLE_BOOKS, findBook, formatReference, nextOccurrence, parseReference } from '../index';

describe('книги Біблії', () => {
  it('66 книг, унікальні id і скорочення', () => {
    expect(BIBLE_BOOKS).toHaveLength(66);
    expect(new Set(BIBLE_BOOKS.map((b) => b.id)).size).toBe(66);
    expect(new Set(BIBLE_BOOKS.map((b) => b.short)).size).toBe(66);
  });

  it('знаходить за назвою, скороченням, рос. та англ. варіантами', () => {
    expect(findBook('Івана')?.id).toBe(43);
    expect(findBook('Ів.')?.id).toBe(43);
    expect(findBook('Иоанна')?.id).toBe(43);
    expect(findBook('John')?.id).toBe(43);
    expect(findBook('1 Ів')?.id).toBe(62);
    expect(findBook('І Коринтян')?.id).toBe(46); // кирилична «І» як 1
    expect(findBook('1 Царств')?.id).toBe(9); // рос. нумерація → 1 Самуїлова
    expect(findBook('3 Царств')?.id).toBe(11);
    expect(findBook('Пс')?.id).toBe(19);
    expect(findBook('Псалом')?.id).toBe(19);
    expect(findBook('Об')?.id).toBe(66);
    expect(findBook('Пісня над піснями')?.id).toBe(22);
    expect(findBook('Матв')?.id).toBe(40); // префікс
    expect(findBook('Xyz')).toBeNull();
  });
});

describe('parseReference', () => {
  it('«Ів 3:16-18» → один уривок', () => {
    expect(parseReference('Ів 3:16-18')).toEqual({
      passages: [{ book: 43, chapter: 3, from: 16, to: 18 }],
    });
  });

  it('кілька уривків через «;», без повтору книги, список через кому, цілий розділ', () => {
    const { passages, error } = parseReference('Пс 22; 23:1-3; Мт 5:3, 5, 7-9; Ів. 3.16');
    expect(error).toBeUndefined();
    expect(passages).toEqual([
      { book: 19, chapter: 22, from: null, to: null },
      { book: 19, chapter: 23, from: 1, to: 3 },
      { book: 40, chapter: 5, from: 3, to: null },
      { book: 40, chapter: 5, from: 5, to: null },
      { book: 40, chapter: 5, from: 7, to: 9 },
      { book: 43, chapter: 3, from: 16, to: null },
    ]);
  });

  it('помилки: невідома книга, розділ поза межами, порожньо', () => {
    expect(parseReference('Хтозна 3:1').error).toMatch(/Невідома книга/);
    expect(parseReference('Юди 2').error).toMatch(/лише 1 розд/);
    expect(parseReference('').error).toBeTruthy();
    expect(parseReference('Ів').error).toBeTruthy();
  });

  it('formatReference — людські назви', () => {
    expect(formatReference(parseReference('ів 3:16-18; пс 22').passages)).toBe(
      'Від Івана 3:16-18; Псалми 22',
    );
    expect(formatReference([{ book: 43, chapter: 3, from: 16, to: 16 }], 'short')).toBe('Ів. 3:16');
  });
});

describe('nextOccurrence', () => {
  it('найближча субота 18:00; сьогодні — якщо час ще не минув', () => {
    const wed = new Date(2026, 9, 7, 12, 0); // середа
    const next = nextOccurrence({ weekday: 6, time: '18:00' }, wed);
    expect(next.getDay()).toBe(6);
    expect(next.getHours()).toBe(18);
    expect(next.getDate()).toBe(10);
    const satMorning = new Date(2026, 9, 10, 9, 0);
    expect(nextOccurrence({ weekday: 6, time: '18:00' }, satMorning).getDate()).toBe(10);
    const satEvening = new Date(2026, 9, 10, 19, 0);
    expect(nextOccurrence({ weekday: 6, time: '18:00' }, satEvening).getDate()).toBe(17);
    expect(nextOccurrence({ weekday: null, time: null }, wed).getHours()).toBe(10);
  });
});
