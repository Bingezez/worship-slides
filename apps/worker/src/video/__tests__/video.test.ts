import { expect, it } from 'vitest';
import { loopFilter } from '../loop';
import { isFree } from '../mixkit';
import { isVideo } from '../source';

it('loopFilter: перехід наприкінці, обмеження довжини, короткі без переходу, темніше', () => {
  expect(loopFilter(10.1, false)).toContain('xfade=transition=fade:duration=1.5:offset=7.00');
  expect(loopFilter(500, false)).toContain('trim=0:30.00');
  expect(loopFilter(2, false)).not.toContain('xfade');
  expect(loopFilter(10, true)).toContain('colorlevels');
  expect(loopFilter(10, false)).not.toContain('colorlevels');
});

it('Mixkit: лише вільна ліцензія', () => {
  expect(isFree('<a data-license="videoFree">')).toBe(true);
  expect(isFree('<a data-license="videoRestricted">')).toBe(false);
  expect(isFree('videoFree')).toBe(false);
});

it('isVideo за вмістом', () => {
  expect(isVideo(Buffer.from('\0\0\0\x20ftypisom'))).toBe(true);
  expect(isVideo(Buffer.from('<html>'))).toBe(false);
});
