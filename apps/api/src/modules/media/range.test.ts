import { describe, expect, it } from 'vitest';

// parseRange — чиста функція; імпортуємо її окремо від Nest-декораторів.
import { parseRange } from './range';

describe('parseRange', () => {
  it('без заголовка повертає null', () => {
    expect(parseRange(undefined, 100)).toBeNull();
  });
  it('розбирає повний, відкритий і суфіксний діапазони', () => {
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=50-500', 100)).toEqual({ start: 50, end: 99 });
  });
  it('відхиляє некоректні діапазони', () => {
    expect(parseRange('bytes=200-300', 100)).toBe('invalid');
    expect(parseRange('bytes=9-1', 100)).toBe('invalid');
    expect(parseRange('items=0-1', 100)).toBe('invalid');
    expect(parseRange('bytes=-', 100)).toBe('invalid');
  });
});
