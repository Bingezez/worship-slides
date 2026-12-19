import type { LiveSlide } from '@ws/shared';

/** Рядки слайда для співаків; wrap — довгий текст, який можна переносити. */
export function stageLines(slide: LiveSlide | null | undefined): {
  lines: string[];
  wrap: boolean;
} {
  if (!slide) return { lines: [], wrap: false };
  switch (slide.kind) {
    case 'lyrics':
    case 'text':
      return { lines: slide.lines, wrap: false };
    case 'scripture':
      return {
        lines: slide.verses.map((v) => (slide.verses.length > 1 ? `${v.n} ${v.text}` : v.text)),
        wrap: true,
      };
    case 'title':
      return { lines: [slide.title, slide.subtitle ?? ''].filter(Boolean), wrap: false };
    case 'video':
      return { lines: [`Відео: ${slide.name}`], wrap: false };
    case 'image':
      return { lines: ['Картинка на екрані'], wrap: false };
    case 'countdown':
      return { lines: [slide.title], wrap: false };
    case 'blank':
      return { lines: ['Фон без слів'], wrap: false };
  }
}

/** Розмір шрифту, щоб рядки вмістились у ширину (vw) і висоту (vh) блоку. */
export function fitFont(
  lines: string[],
  widthVw: number,
  heightVh: number,
  maxVw: number,
  scale: number,
  wrap = false,
): string {
  const count = Math.max(1, lines.length);
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const chars = lines.reduce((sum, l) => sum + l.length, 0);
  // з переносом рахуємо, скільки рядків займе весь текст
  const byWidth = wrap
    ? Math.sqrt((widthVw * heightVh) / (chars * 0.9 + 1))
    : widthVw / (longest * 0.56);
  const byHeight = wrap ? maxVw * 2 : heightVh / (count * 1.22);
  return `calc(min(${Math.min(maxVw, byWidth).toFixed(2)}vw, ${byHeight.toFixed(2)}vh) * ${scale})`;
}
