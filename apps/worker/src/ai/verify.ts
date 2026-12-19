function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’`ʼ′]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Перевірка «ШІ не змінив слова» (розділ 18): нормалізований текст входу має
 * містити кожен рядок виходу. Повертає рядки, яких в оригіналі немає.
 */
export function findAlteredLines(input: string, outputLines: string[]): string[] {
  const haystack = ` ${normalize(input)} `;
  return outputLines.filter((line) => {
    const needle = normalize(line);
    return needle !== '' && !haystack.includes(` ${needle} `);
  });
}
