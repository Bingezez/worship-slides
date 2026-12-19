import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderWithChromium } from '../pptx';

const FIXTURE = path.resolve(__dirname, '../../../../../e2e/fixtures/sample.pptx');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe('вбудований рендерер PPTX (Chromium, без LibreOffice і PowerPoint)', () => {
  it('рендерить кожен слайд у PNG 16:9', async () => {
    const pages = await renderWithChromium(FIXTURE);
    expect(pages).toHaveLength(3);
    for (const png of pages) {
      expect(png.subarray(0, 4).equals(PNG_SIGNATURE)).toBe(true);
      // IHDR: ширина і висота — big-endian на зміщеннях 16 і 20
      expect(png.readUInt32BE(16)).toBe(1920);
      expect(png.readUInt32BE(20)).toBe(1080);
    }
    // слайди різні (не одна й та сама картинка тричі)
    expect(pages[0]!.equals(pages[2]!)).toBe(false);
  }, 60_000);
});
