import { describe, expect, it } from 'vitest';
import { ParsedSongZ } from '@ws/shared';
import { detectLanguage, parseHeuristic } from '../heuristic';

describe('parseHeuristic', () => {
  it('розбирає підписані секції та порядок', () => {
    const text = [
      'Куплет 1:',
      'Перший рядок куплета',
      'Другий рядок куплета',
      '',
      'Приспів:',
      'Алілуя, алілуя',
      'Слава Тобі',
      '',
      'Куплет 2',
      'Інший куплет тут',
      '',
      'Приспів',
      '',
      'Бридж:',
      'Міст до фіналу',
    ].join('\n');
    const song = parseHeuristic(text, { title: 'Моя пісня' });

    expect(ParsedSongZ.safeParse(song).success).toBe(true);
    expect(song.title).toBe('Моя пісня');
    expect(song.sections.map((s) => [s.code, s.type, s.label])).toEqual([
      ['V1', 'VERSE', 'Куплет 1'],
      ['C', 'CHORUS', 'Приспів'],
      ['V2', 'VERSE', 'Куплет 2'],
      ['B', 'BRIDGE', 'Бридж'],
    ]);
    expect(song.order).toEqual(['V1', 'C', 'V2', 'C', 'B']);
    expect(song.sections[1]!.lines).toEqual(['Алілуя, алілуя', 'Слава Тобі']);
  });

  it('без підписів: блок, що повторюється, стає приспівом', () => {
    const text = [
      'Назва пісні',
      '',
      'Куплет перший рядок',
      'Куплет другий рядок',
      '',
      'Це приспів',
      'Він повторюється',
      '',
      'Другий куплет рядок',
      'Ще рядок',
      '',
      'Це приспів',
      'Він повторюється',
    ].join('\n');
    const song = parseHeuristic(text);

    expect(song.title).toBe('Назва пісні');
    expect(song.sections.map((s) => s.code)).toEqual(['V1', 'C', 'V2']);
    expect(song.order).toEqual(['V1', 'C', 'V2', 'C']);
    expect(song.warnings.join(' ')).toMatch(/евристично/);
    expect(song.confidence).toBeLessThan(0.6);
  });

  it('без підписів і повторів: усе — куплети', () => {
    const song = parseHeuristic('Рядок один\nРядок два\n\nРядок три\nРядок чотири', { title: 'T' });
    expect(song.sections.map((s) => s.code)).toEqual(['V1', 'V2']);
    expect(song.order).toEqual(['V1', 'V2']);
  });

  it('розуміє «x2» у підписі та нумеровані куплети', () => {
    const text = [
      '1. Перший куплет',
      'ще рядок',
      '',
      'Приспів (x2):',
      'Алілуя',
      '',
      '2. Другий куплет',
    ].join('\n');
    const song = parseHeuristic(text, { title: 'T' });
    expect(song.sections.map((s) => s.code)).toEqual(['V1', 'C', 'V2']);
    expect(song.order).toEqual(['V1', 'C', 'C', 'V2']);
    expect(song.sections[0]!.lines).toEqual(['Перший куплет', 'ще рядок']);
  });

  it('розуміє англійські та російські підписи і дужки', () => {
    const text = [
      '[Verse 1]',
      'Line one',
      '',
      '[Chorus]',
      'Sing it',
      '',
      'Припев:',
      'Пой',
      '',
      '(Bridge)',
      'Over',
    ].join('\n');
    const song = parseHeuristic(text, { title: 'T' });
    expect(song.sections.map((s) => s.type)).toEqual(['VERSE', 'CHORUS', 'CHORUS', 'BRIDGE']);
    expect(song.sections.map((s) => s.code)).toEqual(['V1', 'C', 'C2', 'B']);
  });

  it('підпис і текст в одному рядку', () => {
    const song = parseHeuristic('Приспів: Алілуя, алілуя\nСлава', { title: 'T' });
    expect(song.sections[0]).toMatchObject({ type: 'CHORUS', lines: ['Алілуя, алілуя', 'Слава'] });
  });

  it('бере автора з рядка «Автор:»', () => {
    const song = parseHeuristic('Назва\nАвтор: Іван Франко\n\nРядок один\nРядок два');
    expect(song.title).toBe('Назва');
    expect(song.author).toBe('Іван Франко');
    expect(song.sections).toHaveLength(1);
  });

  it('номер без крапки на початку блоку — це номер куплета', () => {
    const song = parseHeuristic('1 Перший куплет\nі ще 2 Рядки\n\n2 Другий куплет\nрядок', {
      title: 'T',
    });
    expect(song.sections.map((s) => s.code)).toEqual(['V1', 'V2']);
    expect(song.sections[0]!.lines).toEqual(['Перший куплет', 'і ще 2 Рядки']);
    expect(song.sections[1]!.lines).toEqual(['Другий куплет', 'рядок']);
  });

  it('підписи holychords: Intro без тексту, Перед приспів, Пост-Приспів, Програш', () => {
    const text = [
      'Intro:',
      '',
      'Куплет:',
      'Рядок куплета',
      '',
      'Перед приспів:',
      'Рядок пре',
      '',
      'Приспів:',
      'Рядок приспіву',
      '',
      'Програш:',
      '',
      'Куплет:',
      'Другий куплет',
      '',
      'Пост-Приспів:',
      'Фінальний рядок',
    ].join('\n');
    const song = parseHeuristic(text, { title: 'T', key: 'A', tempo: 140 });
    expect(song.sections.map((s) => [s.code, s.type])).toEqual([
      ['V1', 'VERSE'],
      ['PC', 'PRE_CHORUS'],
      ['C', 'CHORUS'],
      ['V2', 'VERSE'],
      ['T', 'TAG'],
    ]);
    expect(song.order).toEqual(['V1', 'PC', 'C', 'V2', 'T']);
    expect(song.key).toBe('A');
    expect(song.tempo).toBe(140);
  });

  it('кидає помилку, якщо тексту немає', () => {
    expect(() => parseHeuristic('   \n  ')).toThrow();
  });
});

describe('detectLanguage', () => {
  it('визначає мову за характерними літерами', () => {
    expect(detectLanguage('Ти є мій Господь, її і ґанок')).toBe('uk');
    expect(detectLanguage('Ты мой Господь, это всё')).toBe('ru');
    expect(detectLanguage('You are my Lord')).toBe('en');
  });
});
