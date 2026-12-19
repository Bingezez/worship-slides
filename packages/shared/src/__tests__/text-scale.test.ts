import { describe, expect, it } from 'vitest';
import { clampTextScale, reduceLive, resolveTheme } from '../live-reducer';
import { INITIAL_LIVE_STATE, LiveStateZ, type LiveDeck } from '../schemas/live';
import { FALLBACK_THEME } from '../schemas/theme';

const deck: LiveDeck = {
  setlistId: 's',
  name: 'S',
  items: [],
  themes: { t1: { ...FALLBACK_THEME, id: 't1', fontSize: 60 } },
  defaultThemeId: 't1',
  logoUrl: null,
  builtAt: 1,
};

describe('масштаб тексту з пульта', () => {
  it('крок ±10 % дає рівні значення й тримається в межах 50–200 %', () => {
    let state = INITIAL_LIVE_STATE;
    state = reduceLive(state, deck, { type: 'textScale', value: state.textScale + 0.1 });
    expect(state.textScale).toBe(1.1);
    state = reduceLive(state, deck, { type: 'textScale', value: state.textScale + 0.1 });
    expect(state.textScale).toBe(1.2);
    expect(clampTextScale(0.3)).toBe(0.5);
    expect(clampTextScale(7)).toBe(2);
    expect(reduceLive(state, deck, { type: 'textScale', value: 1.2 })).toBe(state); // без змін
    expect(reduceLive(state, deck, { type: 'textScale', value: Number.NaN }).textScale).toBe(1);
  });

  it('resolveTheme застосовує масштаб до розміру шрифту, 1 — тема без змін', () => {
    expect(resolveTheme(deck, { themeId: null, textScale: 1 }, null)).toBe(deck.themes['t1']);
    expect(resolveTheme(deck, { themeId: null, textScale: 1.5 }, null).fontSize).toBe(90);
    expect(resolveTheme(deck, { themeId: null }, null).fontSize).toBe(60);
  });

  it('старий збережений стан без textScale читається з масштабом 1', () => {
    const { textScale: _omitted, ...legacy } = INITIAL_LIVE_STATE;
    expect(LiveStateZ.parse(legacy).textScale).toBe(1);
  });
});
