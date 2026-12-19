import { describe, expect, it } from 'vitest';
import {
  chordKey,
  chordsLine,
  extractChordSheet,
  transposeChord,
  transposeLine,
  usesGermanB,
} from '../chords';

describe('акорди', () => {
  it('транспонування акордів', () => {
    expect(transposeChord('Am', 2)).toBe('Bm');
    expect(transposeChord('G', -2)).toBe('F');
    expect(transposeChord('F#m7/C#', 1)).toBe('Gm7/D');
    expect(transposeChord('Bb', 2)).toBe('C');
    expect(transposeChord('C', 0)).toBe('C');
  });
  it('німецький запис: H — сі, B — сі-бемоль', () => {
    expect(usesGermanB('Am  H7  E')).toBe(true);
    expect(usesGermanB('Am  B7  E')).toBe(false);
    expect(transposeChord('Hm', 1, true)).toBe('Cm');
    expect(transposeChord('A', 2, true)).toBe('H');
    expect(transposeChord('A', 1, true)).toBe('B');
    expect(transposeChord('B', 2, true)).toBe('C');
  });
  it('рядок акордів: інше лишається як є', () => {
    expect(transposeLine('Am   F  |  C/E  (G)', 2)).toBe('Bm   G  |  D/F#  (A)');
    expect(transposeLine('N.C.  x2', 2)).toBe('N.C.  x2');
  });
  it('ключ рядка не залежить від регістру й знаків', () => {
    expect(chordKey('Алілуя, Ти — мій Бог!')).toBe(chordKey('алілуя ти мій бог'));
  });
  it('ключ однаковий для «двійників» латиниці й кирилиці', () => {
    expect(chordKey('Вci мoï слoвa')).toBe(chordKey('Всі мої слова'));
  });
  it('акорди з тексту: рядок акордів над словами, кириличні «двійники» в акордах', () => {
    expect(chordsLine('Аm   F  |  C/E')).toBe('Am F | C/E');
    expect(chordsLine('Алілуя, амінь')).toBeNull();
    expect(
      extractChordSheet('Куплет:\nAm   F\nВсі мої слова\nC  G\nЗовсім не нові\n\nБез акордів'),
    ).toEqual({
      [chordKey('Всі мої слова')]: 'Am F',
      [chordKey('Зовсім не нові')]: 'C G',
    });
  });
});
