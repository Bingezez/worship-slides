import { describe, expect, it } from 'vitest';
import { matchesDeclaredMime, sniffMime } from './magic';

const bytes = (...b: number[]) => Buffer.from(b);
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

describe('sniffMime', () => {
  it('розпізнає поширені формати', () => {
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffMime(Buffer.concat([bytes(0x89), Buffer.from('PNG\r\n\x1a\n')]))).toBe('image/png');
    expect(sniffMime(Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1'))).toBe('image/webp');
    expect(sniffMime(Buffer.from('\x00\x00\x00\x20ftypisom', 'latin1'))).toBe('video/mp4');
    expect(sniffMime(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe('video/webm');
    expect(sniffMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffMime(bytes(0x50, 0x4b, 0x03, 0x04))).toBe('application/zip');
    expect(sniffMime(Buffer.from('Просто текст пісні'))).toBe('text/plain');
  });

  it('не розпізнає двійкове сміття', () => {
    expect(sniffMime(bytes(0x00, 0x01, 0x02, 0x03))).toBeNull();
    expect(sniffMime(Buffer.alloc(0))).toBeNull();
  });
});

describe('matchesDeclaredMime', () => {
  it('порівнює вміст із заявленим типом', () => {
    expect(matchesDeclaredMime(bytes(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg')).toBe(true);
    expect(matchesDeclaredMime(bytes(0xff, 0xd8, 0xff, 0xe0), 'image/png')).toBe(false);
    expect(matchesDeclaredMime(bytes(0x50, 0x4b, 0x03, 0x04), PPTX)).toBe(true);
    expect(matchesDeclaredMime(Buffer.from('<script>'), 'image/png')).toBe(false);
  });
});

describe('аудіо', () => {
  it('упізнає формати за вмістом', () => {
    expect(matchesDeclaredMime(Buffer.from('ID3\x03\0\0'), 'audio/mpeg')).toBe(true);
    expect(matchesDeclaredMime(Buffer.from([0xff, 0xfb, 0x90, 0]), 'audio/mpeg')).toBe(true);
    expect(matchesDeclaredMime(Buffer.from('RIFF\0\0\0\0WAVEfmt '), 'audio/wav')).toBe(true);
    expect(matchesDeclaredMime(Buffer.from('OggS\0\x02'), 'audio/ogg')).toBe(true);
    expect(matchesDeclaredMime(Buffer.from('\0\0\0\x20ftypM4A '), 'audio/mp4')).toBe(true);
    expect(matchesDeclaredMime(Buffer.from('просто текст'), 'audio/mpeg')).toBe(false);
  });
});
