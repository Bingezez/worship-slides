// Правила, виведені з корпусу реальних текстів (holychords.pro) і типових форматів — corpus.ts.
import { describe, expect, it } from 'vitest';
import { cleanLine, parseHeuristic, parseLabel } from '../heuristic';
import { preClean } from '../../text/preclean';

const parse = (text: string) => parseHeuristic(preClean(text), { title: 'T' });

describe('parseLabel: форми підписів', () => {
  it('номер перед назвою: «2 Бридж:», «1 Приспів:», «2Verse:», «1-й куплет»', () => {
    expect(parseLabel('2 Бридж:')).toMatchObject({ type: 'BRIDGE', number: 2 });
    expect(parseLabel('1 Приспів:')).toMatchObject({ type: 'CHORUS', number: 1 });
    expect(parseLabel('2Verse:')).toMatchObject({ type: 'VERSE', number: 2 });
    expect(parseLabel('1-й куплет')).toMatchObject({ type: 'VERSE', number: 1 });
  });

  it('повтор після двокрапки і число як повтор: «Приспів: x2», «Брідж:×2», «ПРИСПІВ 2 р.»', () => {
    expect(parseLabel('Приспів: x2')).toMatchObject({ type: 'CHORUS', repeat: 2, rest: '' });
    expect(parseLabel('Брідж:×2')).toMatchObject({ type: 'BRIDGE', repeat: 2 });
    expect(parseLabel('ПРИСПІВ 2 р.')).toMatchObject({ type: 'CHORUS', repeat: 2, number: null });
    expect(parseLabel('Куплет 1 x2')).toMatchObject({ type: 'VERSE', number: 1, repeat: 2 });
    expect(parseLabel('Приспів 2')).toMatchObject({ type: 'CHORUS', number: 2, repeat: 1 });
  });

  it('«Заспів», «Міст», «В кінці», «Кінець», «Перехід», «Програш», «Last Chorus»', () => {
    expect(parseLabel('Заспів 1:')?.type).toBe('PRE_CHORUS');
    expect(parseLabel('Міст:')?.type).toBe('BRIDGE');
    expect(parseLabel('В кінці:')?.type).toBe('OUTRO');
    expect(parseLabel('Кінець')?.type).toBe('OUTRO');
    expect(parseLabel('Перехід:')?.type).toBe('OTHER');
    expect(parseLabel('Програш:')?.type).toBe('OTHER');
    expect(parseLabel('Last Chorus')).toMatchObject({ type: 'CHORUS', text: 'Last Chorus' });
    expect(parseLabel('Бр.:')?.type).toBe('BRIDGE');
  });

  it('короткі коди з двокрапкою, дужки з повтором, римські цифри', () => {
    expect(parseLabel('V1:')).toMatchObject({ type: 'VERSE', number: 1 });
    expect(parseLabel('PC:')).toMatchObject({ type: 'PRE_CHORUS' });
    expect(parseLabel('C: Рядок')).toMatchObject({ type: 'CHORUS', rest: 'Рядок' });
    expect(parseLabel('[Chorus] x2')).toMatchObject({ type: 'CHORUS', repeat: 2 });
    expect(parseLabel('II.')).toMatchObject({ type: 'VERSE', number: 2 });
  });

  it('не підпис: «Приспівуючи…», «Мостом ідемо», «C» без двокрапки, «Final:» — закінчення', () => {
    expect(parseLabel('Приспівуючи йдемо')).toBeNull();
    expect(parseLabel('Мостом ідемо через ріку')).toBeNull();
    expect(parseLabel('C')).toBeNull();
    expect(parseLabel('Final:')?.type).toBe('OUTRO');
  });
});

describe('cleanLine: маркери повтору в кінці рядка', () => {
  it('прибирає «- 2р.», «/2р/», «×2», «(2х)», «(3 рази)»', () => {
    expect(cleanLine('Ти мій Бог - 2р.')).toBe('Ти мій Бог');
    expect(cleanLine('Я люблю Тебе /2р/')).toBe('Я люблю Тебе');
    expect(cleanLine('Святий ×2')).toBe('Святий');
    expect(cleanLine('Величний (2х)')).toBe('Величний');
    expect(cleanLine('Шукати сенс свого життя (3 рази)')).toBe('Шукати сенс свого життя');
    expect(cleanLine('Псалом 23')).toBe('Псалом 23');
  });
});

describe('parseHeuristic: структура', () => {
  it('непідписана строфа після підписаної — та сама секція з розривом слайда', () => {
    const song = parse(`Бридж:
Рядок один
Рядок два

Рядок три
Рядок чотири

Тег:
Рядок тега`);
    expect(song.sections.map((s) => s.code)).toEqual(['B', 'T']);
    expect(song.sections[0]!.lines).toEqual([
      'Рядок один',
      'Рядок два',
      '',
      'Рядок три',
      'Рядок чотири',
    ]);
  });

  it('«2 Приспів» з тими самими строфами — повтор, а не нова секція', () => {
    const song = parse(`1 Куплет:
Рядок куплета

1 Приспів:
Строфа А
ще А

Строфа Б
ще Б

2 Приспів:
Строфа А,
ще А!

Строфа Б
ще Б`);
    expect(song.sections.map((s) => [s.code, s.label])).toEqual([
      ['V1', 'Куплет 1'],
      ['C', 'Приспів'],
    ]);
    expect(song.order).toEqual(['V1', 'C', 'C']);
  });

  it('відома секція + дописана строфа = повтор + окрема частина', () => {
    const song = parse(`Приспів:
Рядок приспіву

Куплет 1:
Рядок куплета

Приспів:
Рядок приспіву

Мовчати не буду
Господь мій живий`);
    expect(song.sections.map((s) => s.code)).toEqual(['C', 'V1', 'V2']);
    expect(song.order).toEqual(['C', 'V1', 'C', 'V2']);
    expect(song.sections[2]!.lines).toEqual(['Мовчати не буду', 'Господь мій живий']);
  });

  it('«Приспів: х2» із двічі виписаним текстом — приспів ×2, не ×4', () => {
    const song = parse(`Приспів:
Святий
Боже

Куплет 1:
Рядок куплета

Приспів: х2
Святий
Боже
Святий
Боже`);
    expect(song.order).toEqual(['C', 'V1', 'C', 'C']);
  });

  it('порожні «Вступ», «Програш», «Модуляція» — не секції й не повтори', () => {
    const song = parse(`Вступ:

Куплет 1:
Рядок

Перехід:
Рядок переходу

Модуляція

Приспів:
Рядок приспіву

Програш:

Приспів`);
    expect(song.sections.map((s) => [s.code, s.label])).toEqual([
      ['V1', 'Куплет 1'],
      ['X', 'Перехід'],
      ['C', 'Приспів'],
    ]);
    expect(song.order).toEqual(['V1', 'X', 'C', 'C']);
  });

  it('підписи автора зберігаються («Заспів 2», «Міст», «В кінці»), канонічні — українською', () => {
    const song = parse(`Verse 1:
Рядок а

Chorus:
Рядок б

Заспів 2:
Рядок в

Міст:
Рядок г

В кінці:
Рядок д`);
    expect(song.sections.map((s) => [s.code, s.type, s.label])).toEqual([
      ['V1', 'VERSE', 'Куплет 1'],
      ['C', 'CHORUS', 'Приспів'],
      ['PC', 'PRE_CHORUS', 'Заспів 2'],
      ['B', 'BRIDGE', 'Міст'],
      ['O', 'OUTRO', 'В кінці'],
    ]);
  });

  it('«Приспів 1» / «Приспів 2» різні; посилання «Приспів 1» наприкінці — на перший', () => {
    const song = parse(`Приспів 1
Перший приспів

Куплет 1
Рядок куплета

Приспів 2
Другий приспів

Приспів 1`);
    expect(song.sections.map((s) => [s.code, s.label])).toEqual([
      ['C', 'Приспів 1'],
      ['V1', 'Куплет 1'],
      ['C2', 'Приспів 2'],
    ]);
    expect(song.order).toEqual(['C', 'V1', 'C2', 'C']);
  });

  it('«(2 рази)» окремим рядком після блоку — повтор блоку; «[Chorus] x2» — повтор приспіву', () => {
    const song = parse(`[Verse 1]
Line

[Chorus]
Sing
(2 рази)

[Verse 2]
More

[Chorus] x2`);
    expect(song.order).toEqual(['V1', 'C', 'C', 'V2', 'C', 'C']);
    expect(song.sections[1]!.lines).toEqual(['Sing']);
  });

  it('усе одним блоком: підписи з двокрапкою посеред тексту', () => {
    const song = parse(`Куплет 1: Рядок один
Рядок два
Приспів: Рядок приспіву
Куплет 2: Рядок три
Приспів:`);
    expect(song.sections.map((s) => s.lines)).toEqual([
      ['Рядок один', 'Рядок два'],
      ['Рядок приспіву'],
      ['Рядок три'],
    ]);
    expect(song.order).toEqual(['V1', 'C', 'V2', 'C']);
  });

  it('роздільник «---» і рядки-сміття не стають текстом', () => {
    const song = parse(`Куплет 1:
Рядок
---
chords:
Приспів:
Рядок приспіву`);
    expect(song.sections.map((s) => s.lines)).toEqual([['Рядок'], ['Рядок приспіву']]);
  });
});

describe('preClean: акорди в реальних текстах', () => {
  it('рядки тактів, N.C., |: :| і акорди в дужках зникають, текст лишається', () => {
    expect(
      preClean(`Інтро:
| H /// | H /// | G#m /// | G#m /// |
N.C.
|: Am      F
Я співаю Тобі
   C      G     :|
(Am) Lord I lift (F) Your name
H (F#)
Богу хвалу віддавай`),
    ).toBe(`Інтро:
Я співаю Тобі
Lord I lift Your name
Богу хвалу віддавай`);
  });
});
