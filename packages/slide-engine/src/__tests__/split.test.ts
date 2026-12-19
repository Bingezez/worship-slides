import { describe, expect, it } from 'vitest';
import { slidesToText, splitSection, textToSlides, wrapLine } from '../split';

const opts = { maxLines: 4, maxChars: 40 };

describe('wrapLine', () => {
  it('не чіпає короткий рядок', () => {
    expect(wrapLine('Свят, свят, свят Господь', 40)).toEqual(['Свят, свят, свят Господь']);
  });

  it('переносить довгий рядок по пробілу, найближчому до середини', () => {
    const line = 'Ти гідний слави і хвали навіки віків Господь мій';
    const parts = wrapLine(line, 30);
    expect(parts).toHaveLength(2);
    expect(parts.join(' ')).toBe(line);
    expect(Math.abs(parts[0]!.length - parts[1]!.length)).toBeLessThanOrEqual(8);
  });

  it('віддає перевагу розділовому знаку біля середини', () => {
    const line = 'Величаю Тебе, мій Спаситель, і співаю Тобі хвалу';
    expect(wrapLine(line, 30)).toEqual(['Величаю Тебе, мій Спаситель,', 'і співаю Тобі хвалу']);
  });

  it('рекурсивно ділить дуже довгий рядок, не змінюючи слів', () => {
    const line = Array.from({ length: 30 }, (_, i) => `слово${i}`).join(' ');
    const parts = wrapLine(line, 40);
    expect(parts.every((p) => p.length <= 40)).toBe(true);
    expect(parts.join(' ')).toBe(line);
  });

  it('не ділить одне слово без пробілів', () => {
    const word = 'а'.repeat(60);
    expect(wrapLine(word, 40)).toEqual([word]);
  });
});

describe('splitSection', () => {
  it('повертає порожній масив для порожнього входу', () => {
    expect(splitSection([], opts)).toEqual([]);
    expect(splitSection(['', '  '], opts)).toEqual([]);
  });

  it('жадібно групує по maxLines', () => {
    const lines = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    expect(splitSection(lines, opts)).toEqual([
      ['a', 'b', 'c', 'd'],
      ['e', 'f', 'g', 'h'],
    ]);
  });

  it('перебалансовує 3+1 у 2+2', () => {
    expect(splitSection(['a', 'b', 'c', 'd'], { maxLines: 3, maxChars: 40 })).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('перебалансовує 4+1 у 3+2', () => {
    expect(splitSection(['a', 'b', 'c', 'd', 'e'], opts)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ]);
  });

  it('не перебалансовує, коли попередній слайд має менше 3 рядків', () => {
    expect(splitSection(['a', 'b', 'c'], { maxLines: 2, maxChars: 40 })).toEqual([
      ['a', 'b'],
      ['c'],
    ]);
  });

  it('тримає частини перенесеного рядка на одному слайді', () => {
    const long = 'Ти гідний слави і хвали навіки віків Господь мій Спаситель';
    const slides = splitSection(['a', 'b', 'c', long], { maxLines: 4, maxChars: 34 });
    // 3 короткі + 2 частини довгого не влазять у 4 → довгий рядок цілком іде на другий слайд
    expect(slides).toHaveLength(2);
    expect(slides[0]).toEqual(['a', 'b', 'c']);
    expect(slides[1]!.join(' ')).toBe(long);
  });

  it('обрізає пробіли; порожній рядок — межа строфи, тобто розрив слайда', () => {
    expect(splitSection(['  a  ', '', 'b'], opts)).toEqual([['a'], ['b']]);
    expect(splitSection(['', 'a', '', '', 'b', ''], opts)).toEqual([['a'], ['b']]);
    expect(splitSection(['a', 'b', 'c', 'd', 'e', '', 'f'], opts)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
      ['f'],
    ]);
  });

  it('зберігає всі слова в початковому порядку', () => {
    const lines = [
      'Господь мій Пастир, і я не матиму нестачі ні в чому на землі',
      'На пасовиськах зелених Він мене пасе',
      'До тихих вод мене веде',
      'Душу мою Він відживляє',
      'Провадить мене стежками правди ради Імені Свого святого',
    ];
    const flat = splitSection(lines, { maxLines: 2, maxChars: 32 }).flat().join(' ');
    expect(flat).toBe(lines.join(' '));
  });

  it('maxLines менше 1 трактує як 1', () => {
    expect(splitSection(['a', 'b'], { maxLines: 0, maxChars: 40 })).toEqual([['a'], ['b']]);
  });
});

describe('textToSlides / slidesToText', () => {
  it('порожній рядок розділяє слайди', () => {
    expect(textToSlides('a\nb\n\nc\n\n\n d \n')).toEqual([['a', 'b'], ['c'], ['d']]);
  });

  it('round-trip', () => {
    const slides = [['a', 'b'], ['c']];
    expect(textToSlides(slidesToText(slides))).toEqual(slides);
  });
});
