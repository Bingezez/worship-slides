export type Extracted = {
  title?: string;
  author?: string;
  /** Тональність, напр. "A", "C#m". */
  key?: string;
  /** Темп, BPM. */
  tempo?: number;
  /** Посилання на відео. */
  videoUrl?: string;
  /** Текст з переносами рядків. */
  rawText: string;
};

/** Сторінка-добірка: плейлист, альбом, виконавець. */
export type ExtractedCollection = {
  name: string;
  songs: Array<{ url: string; title: string; author: string | null }>;
};

/** Адаптер сайту з текстами пісень (розділ 6.2). */
export interface SiteAdapter {
  /** Домени без www, напр. ["example-songs.com"]. */
  domains: string[];
  /** true, якщо текст рендериться JavaScript-ом і потрібен браузер. */
  needsBrowser: boolean;
  /** null — сторінку не розпізнано; тоді спрацьовує загальний шлях (Readability). */
  extract(html: string, url: string): Extracted | null;
  /** Якщо сторінка — перелік пісень (плейлист тощо), повертає його; інакше null. */
  extractCollection?(html: string, url: string): ExtractedCollection | null;
}
