import { describe, expect, it } from 'vitest';
import { tailGain } from '../audio-player';
import { audioMime, computePeaks } from '../upload';

describe('аудіо', () => {
  it('tailGain згасає перед кінцем, а повтор — ні', () => {
    expect(tailGain(0, 10, 2, false)).toBe(1);
    expect(tailGain(9, 10, 2, false)).toBe(0.5);
    expect(tailGain(11, 10, 2, false)).toBe(0);
    expect(tailGain(9, 10, 2, true)).toBe(1);
  });

  it('audioMime за розширенням', () => {
    expect(audioMime('Пісня.MP3')).toBe('audio/mpeg');
    expect(audioMime('a.m4a')).toBe('audio/mp4');
    expect(audioMime('a.png')).toBeNull();
  });

  it('computePeaks нормалізує до 1', () => {
    const peaks = computePeaks(new Float32Array(8000).fill(0.5), 100);
    expect(peaks).toHaveLength(100);
    expect(Math.max(...peaks)).toBe(1);
  });
});
