import { z } from 'zod';

/**
 * Писання: книги Біблії (нумерація 1–66 як у bolls.life і більшості перекладів),
 * розбір посилань на кшталт «Ів. 3:16-18», «Пс 22:1-6; 23», «1 Кор 13».
 */

export type BibleBook = {
  /** 1–66 */
  id: number;
  /** Назва українською (Огієнко). */
  name: string;
  /** Коротка назва для підписів на слайді. */
  short: string;
  chapters: number;
  /** Усі варіанти написання (укр., рос., англ., скорочення) — для пошуку. */
  aliases: string[];
};

const b = (
  id: number,
  name: string,
  short: string,
  chapters: number,
  aliases: string,
): BibleBook => ({ id, name, short, chapters, aliases: aliases.split(' ').filter(Boolean) });

export const BIBLE_BOOKS: BibleBook[] = [
  b(1, 'Буття', 'Бут.', 50, 'Буття Бут Бытие Быт Genesis Gen Ge'),
  b(2, 'Вихід', 'Вих.', 40, 'Вихід Вих Исход Исх Exodus Exod Ex'),
  b(3, 'Левит', 'Лев.', 27, 'Левит Лев Левіт Leviticus Lev Le'),
  b(4, 'Числа', 'Чис.', 36, 'Числа Чис Numbers Num Nu'),
  b(
    5,
    'Повторення Закону',
    'Повт.',
    34,
    'Повторення Повт Второзаконня Второзаконие Втор Deuteronomy Deut De',
  ),
  b(6, 'Ісус Навин', 'Нав.', 24, 'Навин Нав ІсусНавин ИисусНавин Joshua Josh Jos'),
  b(7, 'Книга Суддів', 'Суд.', 21, 'Суддів Суд Судей Judges Judg Jdg'),
  b(8, 'Рут', 'Рут', 4, 'Рут Руф Руфь Ruth Ru'),
  b(9, '1 Самуїлова', '1 Сам.', 31, '1Самуїлова 1Сам 1Царств 1Цар 1Samuel 1Sam 1Sa'),
  b(10, '2 Самуїлова', '2 Сам.', 24, '2Самуїлова 2Сам 2Царств 2Samuel 2Sam 2Sa'),
  b(11, '1 Царів', '1 Цар.', 22, '1Царів 1Цар 3Царств 3Цар 1Kings 1Ki 1Kgs'),
  b(12, '2 Царів', '2 Цар.', 25, '2Царів 2Цар 4Царств 4Цар 2Kings 2Ki 2Kgs'),
  b(13, '1 Хроніки', '1 Хр.', 29, '1Хроніки 1Хр 1Хрон 1Паралипоменон 1Пар 1Chronicles 1Chr 1Ch'),
  b(14, '2 Хроніки', '2 Хр.', 36, '2Хроніки 2Хр 2Хрон 2Паралипоменон 2Пар 2Chronicles 2Chr 2Ch'),
  b(15, 'Ездра', 'Езд.', 10, 'Ездра Езд Ездри Ezra Ezr'),
  b(16, 'Неемія', 'Неем.', 13, 'Неемія Неем Неемия Nehemiah Neh Ne'),
  b(17, 'Естер', 'Ест.', 10, 'Естер Ест Есфирь Есф Esther Esth Est'),
  b(18, 'Йов', 'Йов', 42, 'Йов Иов Job'),
  b(19, 'Псалми', 'Пс.', 150, 'Псалми Пс Псалом Псалтир Псалтирь Psalms Psalm Ps Psa'),
  b(20, 'Приповісті', 'Прип.', 31, 'Приповісті Прип Притчі Притчи Притч Proverbs Prov Pr'),
  b(
    21,
    'Екклезіяст',
    'Еккл.',
    12,
    'Екклезіяст Еккл Екклезіаст Екклесиаст Еккл Ecclesiastes Eccl Ec',
  ),
  b(
    22,
    'Пісня над піснями',
    'Пісн.',
    8,
    'Пісня Пісн ПісняПісень ПесньПесней Песн Song SongofSongs Sos',
  ),
  b(23, 'Ісая', 'Іс.', 66, 'Ісая Іс Ісаї Исаия Ис Isaiah Isa'),
  b(24, 'Єремія', 'Єр.', 52, 'Єремія Єр Иеремия Иер Jeremiah Jer'),
  b(25, 'Плач Єремії', 'Плач', 5, 'Плач ПлачЄремії ПлачИеремии Lamentations Lam'),
  b(26, 'Єзекіїль', 'Єз.', 48, 'Єзекіїль Єз Єзек Иезекииль Иез Ezekiel Ezek Eze'),
  b(27, 'Даниїл', 'Дан.', 12, 'Даниїл Дан Даниил Daniel Dan Da'),
  b(28, 'Осія', 'Ос.', 14, 'Осія Ос Осия Hosea Hos Ho'),
  b(29, 'Йоіл', 'Йоіл', 4, 'Йоіл Йоїл Иоиль Joel Joe'),
  b(30, 'Амос', 'Ам.', 9, 'Амос Ам Amos Am'),
  b(31, 'Овдій', 'Овд.', 1, 'Овдій Овд Авдий Авд Obadiah Obad Ob'),
  b(32, 'Йона', 'Йона', 4, 'Йона Иона Jonah Jon'),
  b(33, 'Михей', 'Мих.', 7, 'Михей Мих Micah Mic'),
  b(34, 'Наум', 'Наум', 3, 'Наум Nahum Nah Na'),
  b(35, 'Авакум', 'Ав.', 3, 'Авакум Ав Аввакум Авв Habakkuk Hab'),
  b(36, 'Софонія', 'Соф.', 3, 'Софонія Соф София Zephaniah Zeph Zep'),
  b(37, 'Огій', 'Ог.', 2, 'Огій Ог Аггей Агг Haggai Hag'),
  b(38, 'Захарій', 'Зах.', 14, 'Захарій Зах Захарія Захария Zechariah Zech Zec'),
  b(39, 'Малахії', 'Мал.', 4, 'Малахії Мал Малахія Малахия Malachi Mal'),
  b(40, 'Від Матвія', 'Мт.', 28, 'Матвія Мт Матв Матфея Мф Matthew Matt Mt'),
  b(41, 'Від Марка', 'Мр.', 16, 'Марка Мр Марк Mark Mk'),
  b(42, 'Від Луки', 'Лк.', 24, 'Луки Лк Лука Luke Lk'),
  b(43, 'Від Івана', 'Ів.', 21, 'Івана Ів Іван Иоанна Ин Иоан John Jn Joh'),
  b(44, 'Дії', 'Дії', 28, 'Дії Діяння Деяния Деян Acts Ac'),
  b(45, 'До римлян', 'Рим.', 16, 'Римлян Рим Римлянам Romans Rom Ro'),
  b(46, '1 до коринтян', '1 Кор.', 16, '1Коринтян 1Кор 1Коринфянам 1Corinthians 1Cor 1Co'),
  b(47, '2 до коринтян', '2 Кор.', 13, '2Коринтян 2Кор 2Коринфянам 2Corinthians 2Cor 2Co'),
  b(48, 'До галатів', 'Гал.', 6, 'Галатів Гал Галатам Galatians Gal Ga'),
  b(49, 'До ефесян', 'Еф.', 6, 'Ефесян Еф Ефесянам Ephesians Eph'),
  b(50, 'До филипʼян', 'Флп.', 4, 'Филипʼян Филипян Флп Фил Филиппийцам Philippians Phil Php'),
  b(51, 'До колосян', 'Кол.', 4, 'Колосян Кол Колоссянам Colossians Col'),
  b(
    52,
    '1 до солунян',
    '1 Сол.',
    5,
    '1Солунян 1Сол 1Фессалоникийцам 1Фес 1Thessalonians 1Thess 1Th',
  ),
  b(
    53,
    '2 до солунян',
    '2 Сол.',
    3,
    '2Солунян 2Сол 2Фессалоникийцам 2Фес 2Thessalonians 2Thess 2Th',
  ),
  b(54, '1 Тимофію', '1 Тим.', 6, '1Тимофію 1Тим 1Тимофею 1Timothy 1Tim 1Ti'),
  b(55, '2 Тимофію', '2 Тим.', 4, '2Тимофію 2Тим 2Тимофею 2Timothy 2Tim 2Ti'),
  b(56, 'До Тита', 'Тит.', 3, 'Тита Тит Титу Titus Tit'),
  b(57, 'До Филимона', 'Флм.', 1, 'Филимона Флм Филимону Philemon Phlm Phm'),
  b(58, 'До євреїв', 'Євр.', 13, 'Євреїв Євр Евреям Евр Hebrews Heb'),
  b(59, 'Якова', 'Як.', 5, 'Якова Як Яків Иакова Иак James Jas Jm'),
  b(60, '1 Петра', '1 Пет.', 5, '1Петра 1Пет 1Петр 1Peter 1Pet 1Pe'),
  b(61, '2 Петра', '2 Пет.', 3, '2Петра 2Пет 2Петр 2Peter 2Pet 2Pe'),
  b(62, '1 Івана', '1 Ів.', 5, '1Івана 1Ів 1Иоанна 1Ин 1John 1Jn'),
  b(63, '2 Івана', '2 Ів.', 1, '2Івана 2Ів 2Иоанна 2Ин 2John 2Jn'),
  b(64, '3 Івана', '3 Ів.', 1, '3Івана 3Ів 3Иоанна 3Ин 3John 3Jn'),
  b(65, 'Юди', 'Юд.', 1, 'Юди Юд Иуды Иуд Jude Jud'),
  b(
    66,
    'Обʼявлення',
    'Об.',
    22,
    'Обʼявлення Обявлення Об Одкровення Откровение Откр Revelation Rev Re',
  ),
];

/** Нормалізація для порівняння назв книг: без крапок, пробілів, апострофів; «І/I» перед цифрою → цифра. */
export function normalizeBookName(s: string): string {
  return s
    .toLowerCase()
    .replace(/^(?:перш[аеи]й?|перша|first|1st)\s+/u, '1')
    .replace(/^(?:друг[аеи]й?|друга|second|2nd)\s+/u, '2')
    .replace(/^(?:трет[яіє]й?|третя|third|3rd)\s+/u, '3')
    .replace(/^(i{1,3}|і{1,3})(?=\s*\p{L})/u, (m) => String(m.length))
    .replace(/[\s.'’ʼ`-]/gu, '')
    .replace(/^від/u, '')
    .replace(/^до/u, '');
}

const ALIAS_INDEX: Array<{ key: string; book: BibleBook }> = BIBLE_BOOKS.flatMap((book) =>
  [book.name, book.short, ...book.aliases].map((a) => ({ key: normalizeBookName(a), book })),
);

/** Книга за назвою чи скороченням (точний збіг, потім префікс). */
export function findBook(raw: string): BibleBook | null {
  const key = normalizeBookName(raw);
  if (!key) return null;
  const exact = ALIAS_INDEX.find((a) => a.key === key);
  if (exact) return exact.book;
  if (key.length < 2) return null;
  const prefix = ALIAS_INDEX.filter((a) => a.key.startsWith(key));
  const books = [...new Set(prefix.map((a) => a.book))];
  return books.length === 1 ? books[0]! : (books.sort((x, y) => x.id - y.id)[0] ?? null);
}

export type Passage = {
  book: number;
  chapter: number;
  /** Перший вірш; null = увесь розділ. */
  from: number | null;
  /** Останній вірш; null = до кінця розділу (або лише from). */
  to: number | null;
};

const REF_PART =
  /^\s*(\d?\s*[\p{L}ʼ'’.]+(?:\s+[\p{L}ʼ'’.]+)*)\s*\.?\s*(\d{1,3})(?:\s*[:.,]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?\s*$/u;

/**
 * Розбирає посилання: «Ів 3:16», «Івана 3:16-18», «Пс 22», «1 Кор 13:4-7; 13:13», «Мт 5:3, 5».
 * Крапка з комою розділяє уривки; у наступному уривку назву книги можна не повторювати.
 */
export function parseReference(input: string): { passages: Passage[]; error?: string } {
  const passages: Passage[] = [];
  let lastBook: BibleBook | null = null;
  let lastChapter: number | null = null;
  for (const raw of input.split(/[;]+/)) {
    const part = raw.trim();
    if (!part) continue;
    // «, 5» після попереднього уривка — ще вірш(і) того ж розділу
    const sameChapter = /^\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*$/.exec(part);
    if (sameChapter && lastBook && lastChapter !== null && passages.length > 0) {
      passages.push({
        book: lastBook.id,
        chapter: lastChapter,
        from: Number(sameChapter[1]),
        to: sameChapter[2] ? Number(sameChapter[2]) : null,
      });
      continue;
    }
    // «3:16» без книги — та сама книга
    const sameBook = /^\s*(\d{1,3})\s*[:.]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*$/.exec(part);
    if (sameBook && lastBook) {
      lastChapter = Number(sameBook[1]);
      passages.push({
        book: lastBook.id,
        chapter: lastChapter,
        from: Number(sameBook[2]),
        to: sameBook[3] ? Number(sameBook[3]) : null,
      });
      continue;
    }
    // «, 5» — список віршів через кому всередині частини: «Мт 5:3, 5, 7-9»
    const [head, ...extra] = part.split(',');
    const m = REF_PART.exec(head!);
    if (!m) return { passages, error: `Не зрозумів посилання «${part}»` };
    const book = findBook(m[1]!);
    if (!book) return { passages, error: `Невідома книга «${m[1]!.trim()}»` };
    const chapter = Number(m[2]);
    if (chapter < 1 || chapter > book.chapters) {
      return { passages, error: `У книзі ${book.name} лише ${book.chapters} розд.` };
    }
    lastBook = book;
    lastChapter = chapter;
    passages.push({
      book: book.id,
      chapter,
      from: m[3] ? Number(m[3]) : null,
      to: m[4] ? Number(m[4]) : null,
    });
    for (const e of extra) {
      const v = /^\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*$/.exec(e);
      if (!v) return { passages, error: `Не зрозумів «${e.trim()}»` };
      passages.push({ book: book.id, chapter, from: Number(v[1]), to: v[2] ? Number(v[2]) : null });
    }
  }
  if (passages.length === 0) return { passages, error: 'Введіть посилання, напр. «Ів 3:16»' };
  return { passages };
}

/** Людське посилання: «Івана 3:16-18», «Псалми 22». */
export function formatPassage(p: Passage, style: 'short' | 'full' = 'full'): string {
  const book = BIBLE_BOOKS.find((x) => x.id === p.book);
  const name = book ? (style === 'short' ? book.short : book.name) : `Книга ${p.book}`;
  const verses =
    p.from === null ? '' : p.to !== null && p.to !== p.from ? `:${p.from}-${p.to}` : `:${p.from}`;
  return `${name} ${p.chapter}${verses}`;
}

export function formatReference(passages: Passage[], style: 'short' | 'full' = 'full'): string {
  return passages.map((p) => formatPassage(p, style)).join('; ');
}

// ── Схеми API ────────────────────────────────────────────────────────────────

export const PassageZ = z.object({
  book: z.number().int().min(1).max(66),
  chapter: z.number().int().min(1).max(150),
  from: z.number().int().min(1).max(200).nullable(),
  to: z.number().int().min(1).max(200).nullable(),
});

/** Писання в елементі сетліста. */
export const ScriptureZ = z.object({
  /** Порожні, доки пункт ще не заповнили. */
  translation: z.string().max(20),
  /** Посилання як його ввели (для редагування). */
  reference: z.string().trim().max(200),
  /** Віршів на слайд: 0 = автоматично за довжиною. */
  versesPerSlide: z.number().int().min(0).max(10).default(0),
});
export type Scripture = z.infer<typeof ScriptureZ>;

export const BibleVerseZ = z.object({
  book: z.number().int(),
  chapter: z.number().int(),
  verse: z.number().int(),
  text: z.string(),
});
export type BibleVerse = z.infer<typeof BibleVerseZ>;

export const BiblePassageResponseZ = z.object({
  translation: z.string(),
  reference: z.string(),
  passages: z.array(PassageZ),
  verses: z.array(BibleVerseZ),
});
export type BiblePassageResponse = z.infer<typeof BiblePassageResponseZ>;

export const BibleTranslationZ = z.object({
  id: z.string(),
  name: z.string(),
  language: z.string(),
  /** Встановлено локально (кількість віршів) або 0, якщо ще ні. */
  verses: z.number().int(),
  installed: z.boolean(),
  /** Завдання встановлення, що триває (id ImportJob). */
  installing: z.string().nullable(),
});
export type BibleTranslation = z.infer<typeof BibleTranslationZ>;

/** Переклади, які можна встановити одним кліком (джерело — bolls.life, повні дампи JSON). */
export const BIBLE_CATALOG: Array<{ id: string; name: string; language: string }> = [
  { id: 'UBIO', name: 'Огієнко (1962)', language: 'uk' },
  { id: 'UTT', name: 'Турконяк, УБТ (LXX)', language: 'uk' },
  { id: 'HOM', name: 'Хоменко (1963)', language: 'uk' },
  { id: 'UMT', name: 'Сучасною мовою (WBTC)', language: 'uk' },
  { id: 'CUV23', name: 'Сучасний переклад УБТ (2020–2023)', language: 'uk' },
  { id: 'UKRK', name: 'Куліш (1903)', language: 'uk' },
  { id: 'SYNOD', name: 'Синодальный (рос.)', language: 'ru' },
  { id: 'KJV', name: 'King James Version', language: 'en' },
  { id: 'NIV', name: 'New International Version (1984)', language: 'en' },
  { id: 'ESV', name: 'English Standard Version', language: 'en' },
];

export const BibleInstallZ = z.object({ id: z.string().min(1).max(20) });
export const BibleSearchZ = z.object({
  translation: z.string().min(1).max(20),
  q: z.string().trim().min(3).max(100),
});
