import { describe, expect, it } from 'vitest';
import { isChordLine, preClean } from '../preclean';

describe('isChordLine', () => {
  it('розпізнає рядки акордів', () => {
    expect(isChordLine('Am  F  C  G')).toBe(true);
    expect(isChordLine('C#m7   A/C#  Bsus4  E')).toBe(true);
    expect(isChordLine('Dm | G7 | Cmaj7 | Am')).toBe(true);
    expect(isChordLine('H7  Em  x2')).toBe(true);
    expect(isChordLine('G')).toBe(true);
  });

  it('не чіпає рядки тексту', () => {
    expect(isChordLine('Свят, свят, свят Господь')).toBe(false);
    expect(isChordLine('Amazing grace, how sweet the sound')).toBe(false);
    expect(isChordLine('A mighty fortress is our God')).toBe(false);
    expect(isChordLine('')).toBe(false);
    expect(isChordLine('Приспів:')).toBe(false);
  });

  it('поріг 70 %: один акорд серед слів — це текст', () => {
    expect(isChordLine('Am ти мій Господь')).toBe(false);
  });
});

describe('preClean', () => {
  it('видаляє рядки акордів, зберігаючи текст', () => {
    const input = ['Am        F', 'Свят Господь', 'C      G', 'Свят навіки'].join('\n');
    expect(preClean(input)).toBe('Свят Господь\nСвят навіки');
  });

  it('вирізає інлайн-акорди у квадратних дужках, але лишає мітки секцій', () => {
    expect(preClean('[Am]Свят [F#m7]Господь\n[Chorus]\n[Приспів]')).toBe(
      'Свят Господь\n[Chorus]\n[Приспів]',
    );
  });

  it('декодує HTML-сутності', () => {
    expect(preClean('Бог &amp; я&nbsp;разом &#1110; &quot;так&quot; &lt;3')).toBe(
      'Бог & я разом і "так" <3',
    );
  });

  it('нормалізує апострофи всередині слів', () => {
    expect(preClean("ім'я імʼя ім’я ім`я")).toBe('імʼя імʼя імʼя імʼя');
  });

  it('не чіпає лапки поза словами', () => {
    expect(preClean("Він сказав: 'Прийди'")).toBe("Він сказав: 'Прийди'");
  });

  it('прибирає зайві пробіли та стискає порожні рядки', () => {
    expect(preClean('  Рядок   один \t тут  \n\n\n\n\nРядок два\r\n')).toBe(
      'Рядок один тут\n\nРядок два',
    );
  });

  it('видаляє рекламу та кнопки «поділитися»', () => {
    const input = [
      'Реклама',
      'Свят Господь',
      'Поділитися',
      'Share on Facebook',
      'Друкувати',
      'Свят навіки',
    ].join('\n');
    expect(preClean(input)).toBe('Свят Господь\nСвят навіки');
  });

  it('не видаляє рядок пісні зі словом, схожим на сміття', () => {
    expect(preClean('Хочу поділитися радістю з усіма людьми навколо')).toBe(
      'Хочу поділитися радістю з усіма людьми навколо',
    );
  });

  it('зберігає порожній рядок як межу секцій після видалення акордів', () => {
    const input = ['Am F', 'Куплет рядок', '', 'C G', 'Приспів рядок'].join('\n');
    expect(preClean(input)).toBe('Куплет рядок\n\nПриспів рядок');
  });
});
