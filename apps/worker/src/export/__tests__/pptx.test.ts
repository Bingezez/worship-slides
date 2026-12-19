import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { FALLBACK_THEME, type LiveDeck } from '@ws/shared';
import { buildPptx } from '../pptx';

// 1×1 PNG
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const deck: LiveDeck = {
  setlistId: 's1',
  name: 'Неділя',
  defaultThemeId: 't1',
  logoUrl: null,
  builtAt: 0,
  themes: {
    t1: {
      ...FALLBACK_THEME,
      id: 't1',
      uppercase: true,
      bgMedia: { id: 'm1', type: 'IMAGE', url: '/api/v1/files/media/t/bg.png', thumbUrl: null },
    },
  },
  items: [
    {
      id: 'i1',
      type: 'SONG',
      title: 'Пісня',
      subtitle: null,
      themeId: null,
      slides: [
        {
          kind: 'lyrics',
          lines: ['Свят Господь', 'Свят навіки'],
          sectionCode: 'V1',
          sectionLabel: 'Куплет 1',
          isFirstOfSection: true,
        },
        {
          kind: 'lyrics',
          lines: ['Алілуя'],
          sectionCode: 'C',
          sectionLabel: 'Приспів',
          isFirstOfSection: true,
          footer: 'CCLI № 123',
        },
      ],
    },
    {
      id: 'i2',
      type: 'BLANK',
      title: 'Пауза',
      subtitle: null,
      themeId: null,
      slides: [{ kind: 'blank' }],
    },
    {
      id: 'i3',
      type: 'PRESENTATION',
      title: 'Слайди',
      subtitle: null,
      themeId: null,
      slides: [{ kind: 'image', url: '/api/v1/files/presentations/t/p1.png' }],
    },
  ],
};

describe('buildPptx', () => {
  it('створює коректний .pptx: слайд на кожен слайд деки, текст і нотатки', async () => {
    const requested: string[] = [];
    const buffer = await buildPptx(deck, async (url) => {
      requested.push(url);
      return { data: PIXEL, mime: 'image/png' };
    });

    const zip = await JSZip.loadAsync(buffer);
    const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slides).toHaveLength(4);

    const first = await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(first).toContain('СВЯТ ГОСПОДЬ'); // uppercase з теми
    expect(first).toContain('Montserrat');
    const second = await zip.file('ppt/slides/slide2.xml')!.async('string');
    expect(second).toContain('CCLI № 123');
    const notes = await zip.file('ppt/notesSlides/notesSlide1.xml')!.async('string');
    expect(notes).toContain('Куплет 1');

    // фон теми завантажується один раз, хоча використаний на трьох слайдах
    expect(requested.filter((u) => u.endsWith('bg.png'))).toHaveLength(1);
    expect(requested).toContain('/api/v1/files/presentations/t/p1.png');
  });

  it('не падає, якщо картинку не вдалося завантажити', async () => {
    const buffer = await buildPptx(deck, async () => {
      throw new Error('нема');
    });
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
  });
});
