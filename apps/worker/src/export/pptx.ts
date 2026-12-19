// Генерація .pptx із деки (розділ 12.1): LAYOUT_WIDE 16:9, фон, overlay, текст за параметрами теми.
import PptxGenJS from 'pptxgenjs';
import { resolveTheme, SLIDE_HEIGHT, SLIDE_WIDTH, type LiveDeck, type Theme } from '@ws/shared';

export type LoadedImage = { data: Buffer; mime: string };
export type ImageLoader = (url: string) => Promise<LoadedImage | null>;

const W = 13.333; // дюйми, LAYOUT_WIDE
const H = 7.5;
const PX_PER_INCH = SLIDE_WIDTH / W; // 144
const inches = (px: number) => px / PX_PER_INCH;
const points = (px: number) => (px / PX_PER_INCH) * 72;
const hex = (color: string) => color.replace('#', '').toUpperCase();
const dataUri = (img: LoadedImage) => `${img.mime};base64,${img.data.toString('base64')}`;

/** PowerPoint не читає WebP і відео як фон — для них беремо мініатюру (JPEG-кадр). */
function backgroundUrl(theme: Theme): string | null {
  const media = theme.bgMedia;
  if (!media) return null;
  if (media.type === 'VIDEO' || media.url.endsWith('.webp')) return media.thumbUrl;
  return media.url;
}

export async function buildPptx(deck: LiveDeck, loadImage: ImageLoader): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = deck.name;

  const images = new Map<string, Promise<LoadedImage | null>>();
  const image = (url: string) => {
    if (!images.has(url))
      images.set(
        url,
        loadImage(url).catch(() => null),
      );
    return images.get(url)!;
  };

  for (const item of deck.items) {
    const theme = resolveTheme(deck, { themeId: null }, item);
    for (const content of item.slides) {
      const slide = pptx.addSlide();
      slide.background = { color: hex(theme.bgColor) };

      if (content.kind === 'image' || content.kind === 'video') {
        // Відео в PPTX не вбудовуємо — лише кадр-постер із назвою ролика в нотатках.
        const src = content.kind === 'image' ? content.url : content.posterUrl;
        // кадр із YouTube лежить на іншому сайті — у файл його не вбудовуємо
        const page = src && !/^https?:/i.test(src) ? await image(src) : null;
        slide.background = { color: '000000' };
        if (content.kind === 'video') slide.addNotes(`Відео: ${content.name}`);
        if (page) {
          slide.addImage({
            data: dataUri(page),
            x: 0,
            y: 0,
            w: W,
            h: H,
            sizing: { type: 'contain', w: W, h: H },
          });
        }
        continue;
      }

      const bgUrl = backgroundUrl(theme);
      const bg = bgUrl ? await image(bgUrl) : null;
      if (bg) {
        if (theme.bgFit === 'contain') {
          slide.addImage({
            data: dataUri(bg),
            x: 0,
            y: 0,
            w: W,
            h: H,
            sizing: { type: 'contain', w: W, h: H },
          });
        } else {
          slide.background = { data: dataUri(bg) };
        }
        if (theme.bgOverlay > 0) {
          slide.addShape('rect', {
            x: 0,
            y: 0,
            w: W,
            h: H,
            fill: { color: '000000', transparency: Math.round((1 - theme.bgOverlay) * 100) },
            line: { color: '000000', width: 0, transparency: 100 },
          });
        }
      }
      if (content.kind === 'blank') continue;

      const lines =
        content.kind === 'title'
          ? [content.title, content.subtitle].filter((l): l is string => Boolean(l))
          : content.kind === 'countdown'
            ? [
                content.title,
                '⏱ ' +
                  new Date(content.until).toLocaleTimeString('uk-UA', {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
              ]
            : content.kind === 'scripture'
              ? content.verses.map((v) => (content.verses.length > 1 ? `${v.n} ${v.text}` : v.text))
              : content.lines;
      const text = lines.join('\n');
      // Текстовий блок за розкладкою теми: поля, ширина, вирівнювання блоку.
      const innerW = SLIDE_WIDTH - 2 * theme.paddingX;
      const boxW = Math.round((innerW * theme.textWidth) / 100);
      const boxX =
        theme.textAlign === 'left'
          ? theme.paddingX
          : theme.textAlign === 'right'
            ? theme.paddingX + innerW - boxW
            : theme.paddingX + Math.round((innerW - boxW) / 2);
      const box = {
        x: inches(boxX),
        y: inches(theme.paddingY),
        w: inches(boxW),
        h: inches(SLIDE_HEIGHT - 2 * theme.paddingY),
      };
      if (theme.plate > 0) {
        slide.addShape('roundRect', {
          ...box,
          rectRadius: 0.1,
          fill: { color: '000000', transparency: Math.round((1 - theme.plate) * 100) },
          line: { color: '000000', width: 0, transparency: 100 },
        });
      }
      slide.addText(theme.uppercase ? text.toUpperCase() : text, {
        ...box,
        margin: theme.plate > 0 ? points(theme.fontSize * 0.5) : 0,
        fontFace: theme.fontFamily,
        fontSize: Math.round(points(theme.fontSize)),
        bold: theme.fontWeight >= 600,
        color: hex(theme.textColor),
        align: theme.textAlign,
        valign: theme.vAlign,
        lineSpacingMultiple: theme.lineHeight,
        charSpacing: theme.letterSpacing
          ? Math.round(theme.letterSpacing * points(theme.fontSize))
          : undefined,
        ...(theme.textStroke > 0
          ? { outline: { size: theme.textStroke / 2, color: '000000' } }
          : {}),
        fit: 'shrink',
        ...(theme.textShadow
          ? {
              shadow: {
                type: 'outer',
                color: '000000',
                opacity: 0.6,
                blur: 6,
                offset: 2,
                angle: 45,
              },
            }
          : {}),
      });

      if (content.kind === 'scripture') {
        slide.addText(content.reference, {
          x: inches(theme.paddingX),
          y: H - 0.7,
          w: inches(SLIDE_WIDTH - 2 * theme.paddingX),
          h: 0.4,
          margin: 0,
          fontFace: theme.fontFamily,
          fontSize: 17,
          color: hex(theme.textColor),
          transparency: 15,
          align: theme.textAlign,
        });
      }
      if (content.kind === 'lyrics') {
        slide.addNotes(`${item.title} — ${content.sectionLabel}`);
        if (content.footer) {
          slide.addText(content.footer, {
            x: inches(theme.paddingX),
            y: H - 0.45,
            w: inches(SLIDE_WIDTH - 2 * theme.paddingX),
            h: 0.3,
            margin: 0,
            fontFace: theme.fontFamily,
            fontSize: 11,
            color: hex(theme.textColor),
            transparency: 35,
            align: 'center',
          });
        }
      }
    }
  }

  return (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
}
