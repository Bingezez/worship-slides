/** Визначення типу файлу за першими байтами (перевірка MIME, розділ 13.2). */
export function sniffMime(head: Buffer): string | null {
  const ascii = (start: number, end: number) => head.subarray(start, end).toString('latin1');

  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
    return 'image/jpeg';
  if (head.length >= 8 && head[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (head.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (head.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'audio/wav';
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';
  // MP3: тег ID3 або одразу аудіокадр MPEG (layer 3)
  if (ascii(0, 3) === 'ID3') return 'audio/mpeg';
  if (head.length >= 4 && head[0] === 0xff && (head[1]! & 0xe6) === 0xe2) return 'audio/mpeg';
  if (head.length >= 12 && ascii(4, 8) === 'ftyp') return 'video/mp4';
  if (
    head.length >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3
  ) {
    return 'video/webm';
  }
  if (head.length >= 4 && ascii(0, 4) === '%PDF') return 'application/pdf';
  if (head.length >= 4 && ascii(0, 2) === 'PK' && head[2] === 0x03 && head[3] === 0x04) {
    return 'application/zip'; // .pptx / .docx — це zip-контейнери
  }
  if (head.length > 0 && !head.includes(0)) return 'text/plain';
  return null;
}

const ZIP_BASED = new Set([
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

/** Чи відповідає вміст файлу заявленому MIME. */
export function matchesDeclaredMime(head: Buffer, declared: string): boolean {
  const actual = sniffMime(head);
  if (!actual) return false;
  if (ZIP_BASED.has(declared)) return actual === 'application/zip';
  // M4A — той самий контейнер MP4
  if (declared === 'audio/mp4') return actual === 'video/mp4';
  return actual === declared;
}
