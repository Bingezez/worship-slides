import { describe, expect, it } from 'vitest';
import { findAlteredLines } from '../verify';

describe('findAlteredLines', () => {
  const input = 'Свят, свят, свят Господь\nСаваоф — імʼя Його!\nВся земля повна слави';

  it('не скаржиться на рядки з оригіналу (пунктуація і регістр не важливі)', () => {
    expect(findAlteredLines(input, ['свят свят свят господь', "Саваоф - ім'я Його"])).toEqual([]);
  });

  it('дозволяє розділити злитий рядок на два', () => {
    expect(findAlteredLines('Перший рядок другий рядок', ['Перший рядок', 'другий рядок'])).toEqual(
      [],
    );
  });

  it('знаходить змінені слова', () => {
    expect(findAlteredLines(input, ['Свят, свят, свят Бог', 'Вся земля повна слави'])).toEqual([
      'Свят, свят, свят Бог',
    ]);
  });

  it('знаходить вигадані рядки', () => {
    expect(findAlteredLines(input, ['Цього рядка не було'])).toHaveLength(1);
  });
});
