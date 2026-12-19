// Промпт розбиття на слайди (розділ 7.3) — опційний, лише для секцій із довгими рядками.
export function splitSystemPrompt(maxLines: number, maxChars: number): string {
  return `Розбий рядки кожної секції на слайди для проектора.
Обмеження: максимум ${maxLines} рядків на слайд, максимум ${maxChars} символів у рядку.
Не рви фразу посередині думки; довгий рядок можна перенести по логічній паузі.
Слова не змінюй, не додавай і не видаляй, порядок слів зберігай.
Поверни JSON: { "sections": [{ "code": "V1", "slides": [["рядок", "рядок"], ...] }] }`;
}

export function splitUserPrompt(sections: Array<{ code: string; lines: string[] }>): string {
  return sections.map((s) => `### ${s.code}\n${s.lines.join('\n')}`).join('\n\n');
}
