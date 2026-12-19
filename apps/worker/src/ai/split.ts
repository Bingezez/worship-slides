// Опційне ШІ-розбиття на слайди для секцій із рядками, довшими за maxChars (розділ 7.3).
import { z } from 'zod';
import type { SplitOptions } from '@ws/slide-engine';
import type { AiClient } from './client';
import { splitSystemPrompt, splitUserPrompt } from './prompts/split';

const LlmSplitZ = z.object({
  sections: z.array(z.object({ code: z.string(), slides: z.array(z.array(z.string())) })),
});

const words = (lines: string[]) => lines.join(' ').replace(/\s+/g, ' ').trim();

/**
 * Повертає розбиття лише для тих секцій, де відповідь ШІ пройшла перевірку:
 * слова не змінено і обмеження дотримано. Решту розбиває детермінований рушій.
 */
export async function aiSplitSections(
  ai: AiClient,
  sections: Array<{ code: string; lines: string[] }>,
  opts: SplitOptions,
): Promise<Map<string, string[][]>> {
  const result = new Map<string, string[][]>();
  if (sections.length === 0) return result;

  let data: z.infer<typeof LlmSplitZ>;
  try {
    const response = await ai.json({
      system: splitSystemPrompt(opts.maxLines, opts.maxChars),
      messages: [{ role: 'user', content: splitUserPrompt(sections) }],
      schema: LlmSplitZ,
      schemaName: 'slide_split',
    });
    data = LlmSplitZ.parse(response.data);
  } catch {
    return result; // будь-яка помилка ШІ → детерміноване розбиття
  }

  const byCode = new Map(sections.map((s) => [s.code, s]));
  const charLimit = Math.ceil(opts.maxChars * 1.15); // невеликий допуск на «логічну паузу»
  for (const answer of data.sections) {
    const source = byCode.get(answer.code);
    if (!source) continue;
    const slides = answer.slides
      .map((slide) => slide.map((l) => l.trim()).filter(Boolean))
      .filter((slide) => slide.length > 0);
    const valid =
      slides.length > 0 &&
      words(slides.flat()) === words(source.lines) &&
      slides.every(
        (slide) => slide.length <= opts.maxLines && slide.every((l) => l.length <= charLimit),
      );
    if (valid) result.set(answer.code, slides);
  }
  return result;
}
