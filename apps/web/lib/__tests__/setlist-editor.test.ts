import { describe, expect, it } from 'vitest';
import type { Setlist } from '@ws/shared';
import {
  applySaved,
  cloneDraft,
  insertAfter,
  parseDuration,
  parseProgram,
  restoreIds,
  schedule,
  classifyQuickInput,
  effectiveOrder,
  pendingDraft,
  pickBestMatch,
  songDraft,
  toDrafts,
  toInput,
  type DraftItem,
} from '../setlist-editor';

const song = {
  id: 's1',
  title: 'Пісня',
  author: null,
  key: null,
  hasChords: false,
  order: ['V1', 'C'],
  sections: [
    { code: 'V1', label: 'Куплет 1' },
    { code: 'C', label: 'Приспів' },
  ],
};

const setlist: Setlist = {
  id: 'l1',
  name: 'Неділя',
  date: '2026-10-04T07:00:00.000Z',
  profile: null,
  isTemplate: false,
  intro: null,
  revision: 0,
  createdAt: '2026-10-01T00:00:00.000Z',
  items: [
    {
      id: 'i1',
      position: 0,
      type: 'SONG',
      songId: 's1',
      song,
      themeId: null,
      orderOverride: [],
      presentation: null,
      media: null,
      title: null,
      text: null,
      countdownTo: null,
      style: null,
      scripture: null,
      audio: null,
      duration: null,
      skipped: false,
      showTitle: true,
      stage: null,
      youtube: null,
      transpose: 0,
      showChords: true,
    },
    {
      id: 'i2',
      position: 1,
      type: 'TEXT',
      songId: null,
      song: null,
      themeId: 't1',
      orderOverride: [],
      presentation: null,
      media: null,
      title: 'Оголошення',
      text: 'Рядок',
      countdownTo: null,
      style: null,
      scripture: null,
      audio: null,
      duration: null,
      skipped: false,
      showTitle: true,
      stage: null,
      youtube: null,
      transpose: 0,
      showChords: true,
    },
  ],
};

const draft = (over: Partial<DraftItem>): DraftItem => ({
  key: 'k',
  type: 'BLANK',
  songId: null,
  song: null,
  themeId: null,
  orderOverride: [],
  presentation: null,
  mediaId: null,
  media: null,
  title: '',
  text: '',
  countdownTo: null,
  style: null,
  scripture: null,
  audio: null,
  duration: null,
  skipped: false,
  showTitle: true,
  stage: null,
  youtube: null,
  transpose: 0,
  showChords: true,
  ...over,
});

describe('setlist editor', () => {
  it('toDrafts → toInput зберігає склад', () => {
    const input = toInput(toDrafts(setlist));
    expect(input).toEqual([
      {
        id: 'i1',
        type: 'SONG',
        songId: 's1',
        themeId: null,
        orderOverride: [],
        presentationJobId: null,
        mediaId: null,
        title: null,
        text: null,
        countdownTo: null,
        style: null,
        scripture: null,
        audio: null,
        duration: null,
        skipped: false,
        showTitle: true,
        stage: null,
        youtube: null,
        transpose: 0,
        showChords: true,
        presentation: null,
      },
      {
        id: 'i2',
        type: 'TEXT',
        songId: null,
        themeId: 't1',
        orderOverride: [],
        presentationJobId: null,
        mediaId: null,
        title: 'Оголошення',
        text: 'Рядок',
        countdownTo: null,
        style: null,
        scripture: null,
        audio: null,
        duration: null,
        skipped: false,
        showTitle: true,
        stage: null,
        youtube: null,
        transpose: 0,
        showChords: true,
        presentation: null,
      },
    ]);
  });

  it('applySaved видає id новим елементам за позицією надсилання', () => {
    const current = [
      draft({ key: 'new1' }),
      draft({ key: 'i1', id: 'i1' }),
      draft({ key: 'later' }),
    ];
    const saved: Setlist = {
      ...setlist,
      items: [{ ...setlist.items[1]!, id: 'srv-new', type: 'BLANK' }, { ...setlist.items[0]! }],
    };
    const result = applySaved(current, ['new1', 'i1'], saved);
    expect(result.map((d) => d.id)).toEqual(['srv-new', 'i1', undefined]);
  });

  it('applySaved не губить правки, зроблені під час запиту', () => {
    const current = [draft({ key: 'a', title: 'нова назва' })];
    const saved: Setlist = {
      ...setlist,
      items: [{ ...setlist.items[1]!, id: 'x', title: 'стара' }],
    };
    expect(applySaved(current, ['a'], saved)[0]).toMatchObject({ id: 'x', title: 'нова назва' });
  });

  it('effectiveOrder: власний порядок → порядок пісні → секції', () => {
    expect(effectiveOrder(draft({ song, orderOverride: ['C'] }))).toEqual(['C']);
    expect(effectiveOrder(draft({ song }))).toEqual(['V1', 'C']);
    expect(effectiveOrder(draft({ song: { ...song, order: [] } }))).toEqual(['V1', 'C']);
    expect(effectiveOrder(draft({}))).toEqual([]);
  });
});

describe('швидке складання сценарію', () => {
  it('тимчасові рядки не надсилаються на сервер', () => {
    const drafts = [songDraft(song), pendingDraft('Імпортую…'), songDraft({ ...song, id: 's2' })];
    expect(toInput(drafts).map((i) => i.songId)).toEqual(['s1', 's2']);
  });

  it('songDraft може зайняти місце тимчасового рядка (той самий key)', () => {
    const placeholder = pendingDraft('…');
    const resolved = songDraft(song, placeholder.key);
    expect(resolved.key).toBe(placeholder.key);
    expect(resolved.pending).toBeUndefined();
    expect(resolved.song?.title).toBe('Пісня');
  });

  it('classifyQuickInput: один рядок — назва або посилання', () => {
    expect(classifyQuickInput('  ')).toEqual({ kind: 'empty' });
    expect(classifyQuickInput('Дотик неба')).toEqual({
      kind: 'single',
      value: 'Дотик неба',
      isUrl: false,
    });
    expect(classifyQuickInput(' https://holychords.pro/13119 ')).toEqual({
      kind: 'single',
      value: 'https://holychords.pro/13119',
      isUrl: true,
    });
  });

  it('classifyQuickInput: кілька посилань і назв — перелік у тому ж порядку', () => {
    expect(classifyQuickInput('https://a.example/1\n\nhttps://a.example/2')).toEqual({
      kind: 'list',
      lines: ['https://a.example/1', 'https://a.example/2'],
      hasUrls: true,
    });
    expect(classifyQuickInput('Дотик неба\r\nhttps://a.example/2\nАдонай')).toEqual({
      kind: 'list',
      lines: ['Дотик неба', 'https://a.example/2', 'Адонай'],
      hasUrls: true,
    });
    expect(classifyQuickInput('Дотик неба\nАдонай')).toMatchObject({
      kind: 'list',
      hasUrls: false,
    });
  });

  it('classifyQuickInput: текст із порожніми рядками або довгими рядками — це пісня', () => {
    expect(classifyQuickInput('Куплет 1:\nРядок\n\nПриспів:\nАлілуя').kind).toBe('lyrics');
    expect(classifyQuickInput(`${'дуже довгий рядок пісні '.repeat(5)}\nще рядок`).kind).toBe(
      'lyrics',
    );
  });

  it('pickBestMatch: точна назва важливіша за порядок у видачі', () => {
    const items = [{ title: 'Адонай, Ти мій Бог' }, { title: 'Величаємо' }, { title: 'Адонай' }];
    expect(pickBestMatch(items, 'адонай')?.title).toBe('Адонай');
    expect(pickBestMatch(items, 'Велич')?.title).toBe('Величаємо');
    expect(pickBestMatch(items, 'мій бог')?.title).toBe('Адонай, Ти мій Бог');
    expect(pickBestMatch(items, 'немає такого')?.title).toBe('Адонай, Ти мій Бог'); // перший із видачі
    expect(pickBestMatch([], 'x')).toBeNull();
  });
});

describe('зручне редагування програми', () => {
  const list = [draft({ key: 'a', id: 'A' }), draft({ key: 'b', id: 'B' })];
  const added = draft({ key: 'n' });
  const order = (afterKey: string | null) => insertAfter(list, [added], afterKey).map((d) => d.key);

  it('insertAfter: початок, середина, кінець, зниклий пункт', () => {
    expect(order('')).toEqual(['n', 'a', 'b']);
    expect(order('a')).toEqual(['a', 'n', 'b']);
    expect(order(null)).toEqual(['a', 'b', 'n']);
    expect(order('немає')).toEqual(['a', 'b', 'n']);
  });

  it('cloneDraft не успадковує id', () => {
    const copy = cloneDraft(list[0]!);
    expect(copy.id).toBeUndefined();
    expect(copy.key).not.toBe('a');
  });

  it('restoreIds: після скасування пункт зберігає id сервера', () => {
    expect(restoreIds([draft({ key: 'x' })], new Map([['x', 'srv']]))[0]!.id).toBe('srv');
  });

  it('parseDuration', () => {
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('5')).toBe(300);
    expect(parseDuration('5:30')).toBe(330);
    expect(parseDuration('1:05:00')).toBe(3900);
    expect(parseDuration('abc')).toBeUndefined();
  });

  it('schedule рахує час початку', () => {
    const plan = schedule(
      [draft({ duration: 60 }), draft({ type: 'HEADER', duration: 99 }), draft({ duration: 30 })],
      0,
    );
    expect(plan).toEqual({ starts: [0, 60000, 60000], total: 90 });
  });
});

it('parseProgram: програма з нотаток', () => {
  expect(
    parseProgram(
      'Квартирник\n\nПрославлення:\n1. Тобі за все слава\nТворчість:\n 2. Аня руханка (3хв)\n3. Благословіння',
    ),
  ).toEqual([
    { header: true, title: 'Прославлення', duration: null },
    { header: false, title: 'Тобі за все слава', duration: null },
    { header: true, title: 'Творчість', duration: null },
    { header: false, title: 'Аня руханка', duration: 180 },
    { header: false, title: 'Благословіння', duration: null },
  ]);
  expect(parseProgram('Куплет 1:\nРядок\nРядок')).toBeNull();
});
