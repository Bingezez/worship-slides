import { describe, expect, it } from 'vitest';
import { planScreens, screenKey } from '../display-window';

const screen = (left: number, label = '') => ({
  availLeft: left,
  availTop: 0,
  availWidth: 1920,
  availHeight: 1080,
  label,
});
const roles = (...args: Parameters<typeof planScreens>) => planScreens(...args).map((c) => c.role);

describe('розподіл моніторів', () => {
  it('один додатковий — завжди слова для всіх, навіть якщо колись був для співаків', () => {
    const only = screen(1920);
    expect(roles([only])).toEqual(['audience']);
    expect(roles([only], { [screenKey(only)]: 'stage' })).toEqual(['audience']);
  });
  it('два — для всіх і для співаків, зліва направо; третій не використовується', () => {
    expect(roles([screen(3840), screen(1920)])).toEqual(['audience', 'stage']);
    expect(roles([screen(1920), screen(3840), screen(5760)])).toEqual(['audience', 'stage', 'off']);
  });
  it('вибір користувача запам’ятовується; ролі не дублюються; для всіх є завжди', () => {
    const a = screen(1920, 'A');
    const b = screen(3840, 'B');
    expect(roles([a, b], { [screenKey(a)]: 'stage', [screenKey(b)]: 'audience' })).toEqual([
      'stage',
      'audience',
    ]);
    expect(roles([a, b], { [screenKey(a)]: 'stage', [screenKey(b)]: 'stage' })).toEqual([
      'stage',
      'audience',
    ]);
    expect(roles([a, b], { [screenKey(a)]: 'audience', [screenKey(b)]: 'off' })).toEqual([
      'audience',
      'off',
    ]);
  });
  it('телевізор — співакам, проектор — усім, незалежно від розташування', () => {
    expect(roles([screen(1920, 'Mi TV'), screen(3840, 'Optoma 1080P')])).toEqual([
      'stage',
      'audience',
    ]);
    expect(roles([screen(1920, 'Optoma 1080P'), screen(3840, 'Mi TV')])).toEqual([
      'audience',
      'stage',
    ]);
    expect(roles([screen(1920, 'LG TV'), screen(3840, 'DELL U2720Q')])).toEqual([
      'stage',
      'audience',
    ]);
    expect(roles([screen(1920, 'DELL'), screen(3840, 'Epson EB')])).toEqual(['stage', 'audience']);
    expect(roles([screen(1920, 'Mi TV')])).toEqual(['audience']);
  });
  it('без додаткових моніторів нічого не призначається', () => {
    expect(planScreens([])).toEqual([]);
  });
});
