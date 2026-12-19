// Файл → текст: .pptx (слайди), .txt, .docx (mammoth), .pdf (pdf-parse).
import path from 'node:path';
import { UserError } from '../errors';
import { pptxSlides, songFromSlides } from './pptx-text';

function decodeText(buffer: Buffer): string {
  const utf8 = buffer.toString('utf8');
  // Багато «\uFFFD» означає, що файл не в UTF-8 — найчастіше це windows-1251.
  const broken = (utf8.match(/\uFFFD/g) ?? []).length;
  if (broken > 0 && broken > utf8.length / 100)
    return new TextDecoder('windows-1251').decode(buffer);
  return utf8.replace(/^\uFEFF/, '');
}

export async function extractFile(
  buffer: Buffer,
  fileName: string,
): Promise<{ text: string; title?: string }> {
  if (path.extname(fileName).toLowerCase() !== '.pptx')
    return { text: await extractFileText(buffer, fileName) };
  let slides: string[][];
  try {
    slides = await pptxSlides(buffer);
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError('Не вдалося прочитати презентацію. Збережіть її ще раз як .pptx.');
  }
  if (slides.length === 0)
    throw new UserError(
      'У презентації немає тексту: мабуть, слова там картинками. Додайте її у програму як презентацію.',
    );
  return songFromSlides(slides, fileName);
}

export async function extractFileText(buffer: Buffer, fileName: string): Promise<string> {
  const ext = path.extname(fileName).toLowerCase();
  try {
    if (ext === '.docx') {
      const mammoth = await import('mammoth');
      return (await mammoth.extractRawText({ buffer })).value;
    }
    if (ext === '.pdf') {
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        return (await parser.getText({ pageJoiner: '' })).text;
      } finally {
        await parser.destroy();
      }
    }
  } catch {
    throw new UserError(
      'Не вдалося прочитати файл. Перевірте, що він не пошкоджений і не захищений паролем.',
    );
  }
  if (ext === '.txt' || ext === '') return decodeText(buffer);
  throw new UserError('Підтримуються файли .pptx, .txt, .docx і .pdf');
}
