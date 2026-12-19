import { DEFAULT_SPLIT, splitSection, type SplitOptions } from './split';

export type DeckSection = {
  code: string;
  label: string;
  lines: string[];
  /** Готове розбиття [[рядок, рядок], ...]; якщо порожнє — розбивається на льоту. */
  slides?: string[][] | null;
  position?: number;
};

export type SongWithSections = {
  order: string[];
  sections: DeckSection[];
};

export type DeckSlide = {
  /** Глобальний номер у пісні. */
  index: number;
  sectionCode: string;
  sectionLabel: string;
  lines: string[];
  isFirstOfSection: boolean;
};

/**
 * Розгортає порядок виконання (з повторами) у плоский список слайдів.
 * Невідомі коди пропускаються; порожній порядок = секції за позицією.
 */
export function buildDeck(
  song: SongWithSections,
  orderOverride?: string[] | null,
  splitOpts: SplitOptions = DEFAULT_SPLIT,
): DeckSlide[] {
  const byCode = new Map(song.sections.map((s) => [s.code, s]));
  const byPosition = [...song.sections].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const order =
    orderOverride && orderOverride.length > 0
      ? orderOverride
      : song.order.length > 0
        ? song.order
        : byPosition.map((s) => s.code);

  const deck: DeckSlide[] = [];
  for (const code of order) {
    const section = byCode.get(code);
    if (!section) continue;

    const stored = (section.slides ?? [])
      .map((slide) => slide.map((l) => l.trim()).filter(Boolean))
      .filter((slide) => slide.length > 0);
    const slides = stored.length > 0 ? stored : splitSection(section.lines, splitOpts);

    slides.forEach((lines, i) => {
      deck.push({
        index: deck.length,
        sectionCode: section.code,
        sectionLabel: section.label,
        lines,
        isFirstOfSection: i === 0,
      });
    });
  }
  return deck;
}
