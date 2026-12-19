# Worship Slides — архітектура веб-сервісу

> Веб-сервіс для церкви: імпорт пісень (URL / текст / файл) → ШІ-парсинг і розбиття на слайди → показ на проекторі з фонами → експорт у PPTX/PDF.
> Дата: 2026-09-30 · Автор: Руслан Сельдюков

---

## Зміст

1. [Цілі та вимоги](#1-цілі-та-вимоги)
2. [Загальна архітектура](#2-загальна-архітектура)
3. [Технологічний стек](#3-технологічний-стек)
4. [Структура репозиторію](#4-структура-репозиторію)
5. [Модель даних (Prisma)](#5-модель-даних-prisma)
6. [Модуль імпорту та парсингу](#6-модуль-імпорту-та-парсингу)
7. [ШІ: промпти та JSON-схеми](#7-ші-промпти-та-json-схеми)
8. [Модуль слайдів і тем](#8-модуль-слайдів-і-тем)
9. [Real-time: пульт ↔ екран](#9-real-time-пульт--екран)
10. [REST API](#10-rest-api)
11. [Frontend: сторінки та UX](#11-frontend-сторінки-та-ux)
12. [Експорт та імпорт презентацій](#12-експорт-та-імпорт-презентацій)
13. [Безпека, ролі, ліцензування](#13-безпека-ролі-ліцензування)
14. [Інфраструктура та деплой](#14-інфраструктура-та-деплой)
15. [Змінні оточення](#15-змінні-оточення)
16. [Roadmap з чеклістами](#16-roadmap-з-чеклістами)
17. [Швидкий старт (команди)](#17-швидкий-старт-команди)
18. [Ризики та рішення](#18-ризики-та-рішення)

---

## 1. Цілі та вимоги

### 1.1 Функціональні

| #   | Вимога                                                           | Пріоритет |
| --- | ---------------------------------------------------------------- | --------- |
| F1  | Імпорт пісні за URL із сайтів з текстами                         | P0        |
| F2  | Імпорт вставленим текстом / файлом (.txt, .docx, .pdf)           | P0        |
| F3  | ШІ-парсинг: назва, автор, секції (куплет/приспів/бридж), порядок | P0        |
| F4  | Автоматичне розбиття на слайди (N рядків, без розриву фраз)      | P0        |
| F5  | Ручне редагування перед збереженням                              | P0        |
| F6  | Показ на проекторі в окремому вікні, синхронізація з пультом     | P0        |
| F7  | Фон під текстом: фото, відео-loop, колір, затемнення             | P1        |
| F8  | Теми (шрифт, розмір, тінь, позиція)                              | P1        |
| F9  | Сетлісти служінь (порядок пісень + блоки)                        | P1        |
| F10 | Експорт у PPTX і PDF                                             | P1        |
| F11 | Імпорт PPTX/PDF як блоку в сетлісті                              | P2        |
| F12 | Пульт з телефона (QR-код)                                        | P2        |
| F13 | Офлайн-режим (PWA)                                               | P2        |
| F14 | Команди та ролі                                                  | P3        |

### 1.2 Нефункціональні

- **Затримка перемикання слайда:** < 100 мс у локальній мережі.
- **User-friendly:** оператор без навчання запускає служіння за 2 хв.
- **Надійність:** якщо зник інтернет, показ продовжується (кеш сетліста).
- **Роздільна здатність:** 16:9 (1920×1080), опційно 4:3.

---

## 2. Загальна архітектура

```
┌──────────────────────┐   ┌──────────────────────┐   ┌─────────────────┐
│  Браузер: ПУЛЬТ      │   │  Браузер: ЕКРАН      │   │ Телефон: ПУЛЬТ  │
│  /control/:setlistId │   │  /display/:roomId    │   │ /remote/:roomId │
└─────────┬────────────┘   └─────────┬────────────┘   └───────┬─────────┘
          │  REST + WebSocket        │ WebSocket               │ WebSocket
          └──────────────┬───────────┴─────────────────────────┘
                         ▼
              ┌──────────────────────┐
              │   Backend (NestJS)   │
              │  REST · Socket.IO    │
              └──┬────────┬───────┬──┘
                 │        │       │
        ┌────────▼──┐ ┌───▼────┐ ┌▼──────────────┐
        │PostgreSQL │ │ Redis  │ │ MinIO / S3     │
        │ (Prisma)  │ │BullMQ  │ │ фони, експорти │
        └───────────┘ └───┬────┘ └───────────────┘
                          ▼
              ┌──────────────────────┐
              │   Worker (Node.js)   │
              │ • parse-url          │──► Playwright + Readability
              │ • ai-structure       │──► LLM API
              │ • export-pptx/pdf    │──► pptxgenjs / Playwright
              │ • import-presentation│──► LibreOffice + pdftoppm
              └──────────────────────┘
```

**Принцип:** все важке (парсинг, ШІ, експорт) виконується асинхронно в черзі. API відповідає миттєво і віддає `jobId`, а статус приходить через WebSocket.

---

## 3. Технологічний стек

| Шар                | Технологія                                 | Навіщо                               |
| ------------------ | ------------------------------------------ | ------------------------------------ |
| Монорепо           | pnpm workspaces + Turborepo                | спільні типи front/back              |
| Frontend           | Next.js 15 (App Router), React, TypeScript | SSR для адмінки, SPA для пульта      |
| UI                 | Tailwind CSS + shadcn/ui + lucide-react    | швидко і красиво                     |
| Стан               | Zustand + TanStack Query                   | локальний стан пульта + кеш API      |
| Drag&Drop          | dnd-kit                                    | сортування сетліста і слайдів        |
| Backend            | NestJS (Fastify adapter)                   | модулі, DI, валідація                |
| Валідація          | zod (спільні схеми в `packages/shared`)    | один контракт для front/back/LLM     |
| Real-time          | Socket.IO                                  | кімнати, reconnect з коробки         |
| БД                 | PostgreSQL 16 + Prisma                     | реляційні дані, повнотекстовий пошук |
| Черга              | BullMQ + Redis                             | задачі парсингу і експорту           |
| Файли              | MinIO (локально) / S3                      | медіа і експорти                     |
| Скрапінг           | Playwright + @mozilla/readability + jsdom  | JS-сайти + очищення                  |
| ШІ                 | OpenAI / Anthropic SDK (structured output) | парсинг і розбиття                   |
| PPTX               | pptxgenjs                                  | генерація .pptx                      |
| PDF                | Playwright `page.pdf()`                    | рендер HTML-слайдів                  |
| Імпорт презентацій | LibreOffice headless + pdftoppm            | PPTX/PDF → PNG                       |
| Auth               | Auth.js (NextAuth) або Lucia               | логін, ролі                          |
| Деплой             | Docker Compose + Caddy                     | HTTPS, простий деплой                |
| Тести              | Vitest + Playwright Test                   | юніт + e2e                           |

---

## 4. Структура репозиторію

```
worship-slides/
├── apps/
│   ├── web/                      # Next.js
│   │   ├── app/
│   │   │   ├── (auth)/login/
│   │   │   ├── songs/            # бібліотека пісень
│   │   │   │   ├── page.tsx
│   │   │   │   ├── import/page.tsx
│   │   │   │   └── [id]/edit/page.tsx
│   │   │   ├── setlists/
│   │   │   │   ├── page.tsx
│   │   │   │   └── [id]/page.tsx
│   │   │   ├── control/[setlistId]/page.tsx   # ПУЛЬТ
│   │   │   ├── display/[roomId]/page.tsx      # ЕКРАН (проектор)
│   │   │   ├── remote/[roomId]/page.tsx       # пульт з телефона
│   │   │   ├── themes/page.tsx
│   │   │   └── media/page.tsx
│   │   ├── components/
│   │   │   ├── slide/SlideRenderer.tsx        # ЄДИНИЙ рендер слайда
│   │   │   ├── control/SlideGrid.tsx
│   │   │   ├── control/LivePreview.tsx
│   │   │   ├── control/Hotkeys.tsx
│   │   │   └── import/ImportWizard.tsx
│   │   ├── lib/socket.ts
│   │   └── public/manifest.json               # PWA
│   ├── api/                      # NestJS
│   │   └── src/
│   │       ├── modules/
│   │       │   ├── songs/
│   │       │   ├── import/
│   │       │   ├── slides/
│   │       │   ├── setlists/
│   │       │   ├── themes/
│   │       │   ├── media/
│   │       │   ├── export/
│   │       │   ├── live/          # Socket.IO gateway
│   │       │   └── auth/
│   │       └── main.ts
│   └── worker/                   # BullMQ processors
│       └── src/
│           ├── processors/
│           │   ├── parse-url.processor.ts
│           │   ├── ai-structure.processor.ts
│           │   ├── export-pptx.processor.ts
│           │   ├── export-pdf.processor.ts
│           │   └── import-presentation.processor.ts
│           ├── scrapers/
│           │   ├── base.adapter.ts
│           │   ├── registry.ts
│           │   └── sites/         # адаптер на кожен сайт
│           └── ai/
│               ├── client.ts
│               └── prompts/
├── packages/
│   ├── shared/                   # zod-схеми, типи, WS-події
│   │   ├── schemas/song.ts
│   │   ├── schemas/slide.ts
│   │   ├── schemas/theme.ts
│   │   └── events.ts
│   ├── slide-engine/             # чиста логіка розбиття на слайди
│   │   ├── split.ts
│   │   ├── expand-order.ts
│   │   └── __tests__/
│   └── db/                       # Prisma schema + client
│       └── prisma/schema.prisma
├── docker/
│   ├── docker-compose.yml
│   ├── docker-compose.dev.yml
│   └── Caddyfile
├── .env.example
├── turbo.json
└── pnpm-workspace.yaml
```

**Ключове правило:** `SlideRenderer.tsx` єдиний. Той самий компонент рендерить слайд на екрані, у прев'ю пульта, у мініатюрах і в PDF-експорті. Тоді те, що бачить оператор, завжди збігається з тим, що на проекторі.

---

## 5. Модель даних (Prisma)

```prisma
generator client { provider = "prisma-client-js" }
datasource db   { provider = "postgresql"; url = env("DATABASE_URL") }

model Team {
  id        String    @id @default(cuid())
  name      String
  users     Membership[]
  songs     Song[]
  setlists  Setlist[]
  themes    Theme[]
  media     Media[]
  createdAt DateTime  @default(now())
}

model User {
  id          String       @id @default(cuid())
  email       String       @unique
  name        String?
  memberships Membership[]
}

enum Role { ADMIN EDITOR OPERATOR }

model Membership {
  userId String
  teamId String
  role   Role   @default(OPERATOR)
  user   User   @relation(fields: [userId], references: [id])
  team   Team   @relation(fields: [teamId], references: [id])
  @@id([userId, teamId])
}

enum SectionType { VERSE CHORUS PRE_CHORUS BRIDGE INTRO OUTRO TAG OTHER }

model Song {
  id         String    @id @default(cuid())
  teamId     String
  team       Team      @relation(fields: [teamId], references: [id])
  title      String
  author     String?
  key        String?          // тональність
  language   String?  @default("uk")
  sourceUrl  String?
  ccliNumber String?
  order      String[]         // ["V1","C","V2","C","B","C"]
  sections   Section[]
  themeId    String?          // тема за замовчуванням для пісні
  theme      Theme?    @relation(fields: [themeId], references: [id])
  tags       String[]
  searchText String           // нормалізований текст для пошуку
  createdAt  DateTime  @default(now())
  updatedAt  DateTime  @updatedAt
  @@index([teamId, title])
}

model Section {
  id       String      @id @default(cuid())
  songId   String
  song     Song        @relation(fields: [songId], references: [id], onDelete: Cascade)
  code     String      // "V1", "C", "B"
  type     SectionType
  label    String      // "Куплет 1"
  lines    String[]
  slides   Json        // [[рядок, рядок], [рядок, рядок]] — готове розбиття
  position Int
  @@unique([songId, code])
}

model Theme {
  id           String  @id @default(cuid())
  teamId       String
  team         Team    @relation(fields: [teamId], references: [id])
  name         String
  fontFamily   String  @default("Montserrat")
  fontSize     Int     @default(64)
  fontWeight   Int     @default(700)
  textColor    String  @default("#FFFFFF")
  textShadow   Boolean @default(true)
  textAlign    String  @default("center")   // left|center|right
  vAlign       String  @default("middle")   // top|middle|bottom
  uppercase    Boolean @default(false)
  maxLines     Int     @default(4)
  bgColor      String  @default("#000000")
  bgMediaId    String?
  bgMedia      Media?  @relation(fields: [bgMediaId], references: [id])
  bgOverlay    Float   @default(0.4)        // затемнення 0..1
  bgBlur       Int     @default(0)
  songs        Song[]
  items        SetlistItem[]
}

enum MediaType { IMAGE VIDEO }

model Media {
  id        String    @id @default(cuid())
  teamId    String
  team      Team      @relation(fields: [teamId], references: [id])
  type      MediaType
  url       String
  thumbUrl  String?
  width     Int?
  height    Int?
  themes    Theme[]
  createdAt DateTime  @default(now())
}

model Setlist {
  id        String        @id @default(cuid())
  teamId    String
  team      Team          @relation(fields: [teamId], references: [id])
  name      String
  date      DateTime
  items     SetlistItem[]
  createdAt DateTime      @default(now())
}

enum ItemType { SONG PRESENTATION TEXT BLANK }

model SetlistItem {
  id           String   @id @default(cuid())
  setlistId    String
  setlist      Setlist  @relation(fields: [setlistId], references: [id], onDelete: Cascade)
  position     Int
  type         ItemType
  songId       String?
  themeId      String?
  theme        Theme?   @relation(fields: [themeId], references: [id])
  orderOverride String[]           // інший порядок секцій для цього служіння
  presentation Json?               // { pages: ["url1.png", ...] }
  text         String?             // оголошення
}

model ImportJob {
  id        String   @id @default(cuid())
  teamId    String
  status    String   // queued|fetching|ai|done|failed
  input     Json     // { url } | { text } | { fileUrl }
  result    Json?    // ParsedSong
  error     String?
  createdAt DateTime @default(now())
}
```

**Пріоритет теми:** `SetlistItem.theme` → `Song.theme` → тема команди за замовчуванням.

---

## 6. Модуль імпорту та парсингу

### 6.1 Пайплайн

```
Вхід (URL | текст | файл)
   │
   ├─ URL ──► 1. Registry: є адаптер для домену?
   │             ├─ так ──► CSS-селектори → сирий текст
   │             └─ ні  ──► Playwright → HTML → Readability → чистий текст
   │
   ├─ Файл ─► .docx (mammoth) / .pdf (pdf-parse) / .txt → текст
   │
   └─ Текст ─► як є
         │
         ▼
   2. Pre-clean (без ШІ): прибрати акорди, HTML-сутності, зайві пробіли,
      нормалізувати апострофи (' ʼ ’ → ʼ), видалити "реклама", "поділитися"
         │
         ▼
   3. AI-structure: LLM → JSON за схемою ParsedSong (zod-валідація)
         │   якщо невалідно → 1 retry з помилкою валідації в промпті
         ▼
   4. Slide-engine: розбиття секцій на слайди (детерміновано + опційно ШІ)
         │
         ▼
   5. Review UI: користувач правит → Save → Song + Sections
```

### 6.2 Інтерфейс адаптера сайту

```ts
// apps/worker/src/scrapers/base.adapter.ts
export interface SiteAdapter {
  domains: string[]; // ["example-songs.com"]
  needsBrowser: boolean; // true, якщо текст рендериться JS
  extract(
    html: string,
    url: string,
  ): {
    title?: string;
    author?: string;
    rawText: string; // текст з переносами рядків
  };
}
```

### 6.3 Детектор акордів (pre-clean)

- Рядок вважається акордовим, якщо ≥ 70 % токенів відповідають регулярці:
  `^[A-H][#b]?(m|maj|min|dim|aug|sus)?\d*(\/[A-H][#b]?)?$`
- Такі рядки видаляються. Інлайн-акорди у квадратних дужках `[Am]` вирізаються.

### 6.4 Правила скрапінгу

- Поважати `robots.txt` (пакет `robots-parser`).
- Rate-limit: 1 запит / 3 с на домен.
- Кеш сирого HTML у Redis на 24 год за URL.
- User-Agent з назвою сервісу і контактом.
- Тільки поштучний імпорт на запит користувача, без масового обходу сайтів.

---

## 7. ШІ: промпти та JSON-схеми

### 7.1 Схема результату (zod, `packages/shared/schemas/song.ts`)

```ts
import { z } from 'zod';

export const SectionTypeZ = z.enum([
  'VERSE',
  'CHORUS',
  'PRE_CHORUS',
  'BRIDGE',
  'INTRO',
  'OUTRO',
  'TAG',
  'OTHER',
]);

export const ParsedSectionZ = z.object({
  code: z.string(), // "V1", "C", "B"
  type: SectionTypeZ,
  label: z.string(), // "Куплет 1"
  lines: z.array(z.string()).min(1),
});

export const ParsedSongZ = z.object({
  title: z.string(),
  author: z.string().nullable(),
  key: z.string().nullable(),
  language: z.string(), // "uk" | "ru" | "en" ...
  sections: z.array(ParsedSectionZ).min(1),
  order: z.array(z.string()).min(1),
  confidence: z.number().min(0).max(1),
  warnings: z.array(z.string()), // "секції не підписані, визначено евристично"
});
export type ParsedSong = z.infer<typeof ParsedSongZ>;
```

### 7.2 Системний промпт структурування

```
Ти — парсер текстів християнських пісень для показу на проекторі.
На вхід — сирий текст сторінки (може містити сміття, меню, акорди).

Завдання:
1. Знайди назву і автора (якщо є).
2. Видали все, що не є текстом пісні: акорди, навігацію, рекламу, коментарі.
3. Розділи текст на секції: VERSE, CHORUS, PRE_CHORUS, BRIDGE, INTRO, OUTRO, TAG.
   - Якщо секції не підписані — визначай за повторами: блок, що повторюється, = CHORUS.
   - Коди: V1, V2..., C, PC, B, T. Лейбли українською: "Куплет 1", "Приспів", "Бридж".
4. Кожну унікальну секцію запиши ОДИН раз у sections.
5. У order запиши повний порядок виконання з повторами (напр. V1,C,V2,C,B,C).
   Якщо в тексті "Приспів x2" — повтори код двічі.
6. НЕ змінюй і НЕ перекладай слова пісні. Лише виправ очевидні помилки розмітки
   (злиті рядки, зайві пробіли).
7. confidence — наскільки ти впевнений у розмітці; у warnings — що варто перевірити.

Відповідай ТІЛЬКИ JSON за наданою схемою.
```

### 7.3 Промпт розбиття на слайди (опційний, для довгих рядків)

```
Розбий рядки секції на слайди для проектора.
Обмеження: максимум {maxLines} рядків на слайд, максимум {maxChars} символів у рядку.
Не рви фразу посередині думки; довгий рядок можна перенести по логічній паузі.
Слова не змінюй. Поверни JSON: { "slides": [["рядок", "рядок"], ...] }
```

### 7.4 Налаштування виклику

| Параметр        | Значення                                                            |
| --------------- | ------------------------------------------------------------------- |
| temperature     | 0                                                                   |
| response_format | JSON schema (structured output)                                     |
| max input       | ~12k символів (обрізати сторінку після Readability)                 |
| retry           | 1 раз з текстом zod-помилки                                         |
| кеш             | хеш(вхідного тексту) → результат у Redis на 7 днів                  |
| фолбек без ШІ   | евристичний парсер: порожній рядок = межа секції, повтори = приспів |

---

## 8. Модуль слайдів і тем

### 8.1 Slide-engine (`packages/slide-engine`)

```ts
// split.ts — детерміноване розбиття
export function splitSection(
  lines: string[],
  opts: { maxLines: number; maxChars: number },
): string[][];

// expand-order.ts — розгортання порядку в плоский список слайдів
export function buildDeck(song: SongWithSections, orderOverride?: string[]): DeckSlide[];

export type DeckSlide = {
  index: number; // глобальний номер у пісні
  sectionCode: string; // "C"
  sectionLabel: string; // "Приспів"
  lines: string[];
  isFirstOfSection: boolean;
};
```

**Алгоритм `splitSection`:**

1. Рядки довші за `maxChars` переносяться по найближчому пробілу / розділовому знаку до середини рядка.
2. Жадібно групуємо по `maxLines`.
3. Якщо останній слайд має 1 рядок, а попередній ≥ 3 — перебалансувати (3+1 → 2+2).
4. Покрити юніт-тестами (Vitest) з фікстурами.

### 8.2 SlideRenderer

```tsx
<SlideRenderer
  slide={DeckSlide | PresentationPage | TextBlock | null}
  theme={Theme}
  mode="display" | "preview" | "thumb" | "print"
/>
```

- Фіксований холст **1920×1080**, масштабується через `transform: scale()` під контейнер.
- Шари (z-index): фон-медіа → overlay (чорний з `bgOverlay`) → текст.
- **Auto-fit тексту:** якщо текст не влазить, зменшувати `fontSize` кроком 2px до мінімуму 36px.
- Відео-фон: `<video autoplay muted loop playsinline>`, не перезапускати при зміні слайда, якщо фон той самий.
- Перехід між слайдами: crossfade 200 мс (вимикається в налаштуваннях).

### 8.3 Спецстани екрана

| Стан           | Що показує                        |
| -------------- | --------------------------------- |
| `SLIDE`        | поточний слайд                    |
| `BLACK`        | чорний екран                      |
| `LOGO`         | логотип церкви                    |
| `CLEAR_TEXT`   | тільки фон, без тексту            |
| `PRESENTATION` | сторінка імпортованої презентації |

---

## 9. Real-time: пульт ↔ екран

### 9.1 Кімната

- `roomId` = короткий код (напр. `ABC123`), прив'язаний до команди.
- Екран відкривається за `/display/ABC123`, телефон за `/remote/ABC123` (QR-код на пульті).
- **Сервер — джерело правди:** стан кімнати зберігається в Redis, екран після reconnect отримує повний стан.

### 9.2 Стан кімнати

```ts
export type LiveState = {
  setlistId: string | null;
  itemId: string | null; // поточний елемент сетліста
  slideIndex: number;
  mode: 'SLIDE' | 'BLACK' | 'LOGO' | 'CLEAR_TEXT';
  themeId: string;
  version: number; // інкремент на кожну зміну
};
```

### 9.3 Події Socket.IO (`packages/shared/events.ts`)

| Подія                           | Напрям           | Payload                                            |
| ------------------------------- | ---------------- | -------------------------------------------------- |
| `room:join`                     | client → server  | `{ roomId, role: "control"\|"display"\|"remote" }` |
| `state:full`                    | server → client  | `LiveState` + дані поточного елемента              |
| `control:goto`                  | control → server | `{ itemId, slideIndex }`                           |
| `control:next` / `control:prev` | control → server | `{}`                                               |
| `control:mode`                  | control → server | `{ mode }`                                         |
| `control:theme`                 | control → server | `{ themeId }`                                      |
| `state:update`                  | server → all     | `Partial<LiveState> & { version }`                 |
| `display:ready`                 | display → server | `{}` (для індикатора «екран підключено»)           |
| `import:progress`               | server → client  | `{ jobId, status, result? }`                       |

### 9.4 Офлайн-стійкість

- При відкритті сетліста пульт і екран **передзавантажують** усі пісні, теми та медіа (Service Worker + Cache API).
- Якщо пульт і екран на одному ноутбуці — фолбек через `BroadcastChannel` без сервера.

---

## 10. REST API

Базовий шлях: `/api/v1`. Усі відповіді валідуються zod-схемами з `packages/shared`.

### Songs

| Метод  | Шлях                   | Опис                                           |
| ------ | ---------------------- | ---------------------------------------------- |
| GET    | `/songs?q=&tag=&page=` | пошук (назва + текст)                          |
| GET    | `/songs/:id`           | пісня з секціями                               |
| POST   | `/songs`               | створити (з ParsedSong після рев'ю)            |
| PATCH  | `/songs/:id`           | редагувати                                     |
| DELETE | `/songs/:id`           | видалити                                       |
| POST   | `/songs/:id/resplit`   | перерахувати слайди з новими maxLines/maxChars |

### Import

| Метод | Шлях               | Опис                     |
| ----- | ------------------ | ------------------------ |
| POST  | `/import/url`      | `{ url }` → `{ jobId }`  |
| POST  | `/import/text`     | `{ text }` → `{ jobId }` |
| POST  | `/import/file`     | multipart → `{ jobId }`  |
| GET   | `/import/jobs/:id` | статус + `ParsedSong`    |

### Setlists

| Метод | Шлях                      | Опис                       |
| ----- | ------------------------- | -------------------------- |
| GET   | `/setlists`               | список                     |
| POST  | `/setlists`               | створити                   |
| GET   | `/setlists/:id`           | з елементами               |
| PUT   | `/setlists/:id/items`     | зберегти порядок/склад     |
| POST  | `/setlists/:id/duplicate` | копія на наступне служіння |

### Themes / Media

| Метод | Шлях                | Опис                            |
| ----- | ------------------- | ------------------------------- |
| CRUD  | `/themes`           | теми                            |
| POST  | `/media/upload-url` | presigned URL для MinIO         |
| POST  | `/media`            | зареєструвати завантажений файл |
| GET   | `/media`            | бібліотека фонів                |

### Export

| Метод | Шлях                  | Опис                                      |
| ----- | --------------------- | ----------------------------------------- |
| POST  | `/export/setlist/:id` | `{ format: "pptx"\|"pdf" }` → `{ jobId }` |
| POST  | `/export/song/:id`    | те саме для однієї пісні                  |
| GET   | `/export/jobs/:id`    | статус + `downloadUrl`                    |

---

## 11. Frontend: сторінки та UX

### 11.1 Карта сторінок

| Сторінка              | Призначення                              |
| --------------------- | ---------------------------------------- |
| `/songs`              | бібліотека: пошук, теги, «Додати пісню»  |
| `/songs/import`       | майстер імпорту (3 кроки)                |
| `/songs/:id/edit`     | редактор секцій, порядку, прев'ю слайдів |
| `/setlists`           | список служінь                           |
| `/setlists/:id`       | складання сетліста (drag&drop)           |
| `/control/:setlistId` | **ПУЛЬТ**                                |
| `/display/:roomId`    | **ЕКРАН** (фулскрін, без UI)             |
| `/remote/:roomId`     | мобільний пульт                          |
| `/themes`             | редактор тем з живим прев'ю              |
| `/media`              | завантаження фонів                       |

### 11.2 Майстер імпорту

1. **Джерело:** вкладки «Посилання» / «Вставити текст» / «Файл».
2. **Обробка:** прогрес «Завантаження → Очищення → ШІ-розмітка» (через `import:progress`).
3. **Рев'ю:** зліва редактор секцій (перейменувати, злити, розділити, змінити тип), справа прев'ю слайдів. Warnings від ШІ жовтими плашками. Кнопка «Зберегти».

### 11.3 Макет пульта

```
┌───────────────┬──────────────────────────────────┬──────────────────┐
│ СЕТЛІСТ       │ СЛАЙДИ ПОТОЧНОЇ ПІСНІ             │ ЗАРАЗ (live)     │
│ 1. Пісня A ●  │ [Куплет 1] [Куплет 1] [Приспів]   │ ┌──────────────┐ │
│ 2. Пісня B    │ [Приспів]  [Куплет 2] ...         │ │   прев'ю     │ │
│ 3. Оголошення │  (клік = показати)                │ └──────────────┘ │
│ + додати      │                                   │ ДАЛІ             │
│               │ Швидкі секції: V1 V2 C B          │ ┌──────────────┐ │
│               │                                   │ └──────────────┘ │
├───────────────┴──────────────────────────────────┴──────────────────┤
│ [■ Чорний] [◎ Лого] [⌫ Без тексту] Тема: [▼]  ● Екран підключено  QR│
└──────────────────────────────────────────────────────────────────────┘
```

### 11.4 Гарячі клавіші

| Клавіша                    | Дія                          |
| -------------------------- | ---------------------------- |
| `→` / `Space` / `PageDown` | наступний слайд (клікер)     |
| `←` / `PageUp`             | попередній слайд             |
| `↓` / `↑`                  | наступна / попередня пісня   |
| `B`                        | чорний екран (toggle)        |
| `L`                        | логотип (toggle)             |
| `X`                        | прибрати текст, лишити фон   |
| `C`                        | перейти до приспіву          |
| `1`…`9`                    | перейти до куплету N         |
| `Esc`                      | повернутися до показу слайда |
| `Ctrl+K`                   | швидкий пошук пісні          |

### 11.5 UX-принципи

- Показ слайда = **один клік**. Жодних підтверджень під час служіння.
- Великі цілі для кліку, темна тема пульта (не сліпить у залі).
- Індикатор «Екран підключено / відключено» завжди на видноті.
- Кнопка «Відкрити екран» відкриває `window.open` з підказкою «перетягніть на проектор і натисніть F11».
- Опційно: Window Management API (`getScreenDetails()`) у Chromium, щоб автоматично відкрити вікно на другому моніторі.

---

## 12. Експорт та імпорт презентацій

### 12.1 PPTX (`export-pptx.processor.ts`)

- `pptxgenjs`, layout `LAYOUT_WIDE` (13.33×7.5 in = 16:9).
- Для кожного `DeckSlide`: фон (зображення; для відео — кадр-постер), напівпрозорий прямокутник-overlay, текстовий блок за параметрами теми.
- Шрифт указується ім'ям; у README попередити, що на ПК має бути встановлено цей шрифт.
- Результат → MinIO → `downloadUrl` (presigned, 1 год).

### 12.2 PDF (`export-pdf.processor.ts`)

- Worker відкриває внутрішню сторінку `/print/setlist/:id?token=...`, яка рендерить усі слайди через `SlideRenderer mode="print"`.
- `page.pdf({ width: "1920px", height: "1080px", printBackground: true })`.
- Гарантує 1:1 вигляд із проектором.

### 12.3 Імпорт PPTX/PDF у сетліст

```
.pptx ──► libreoffice --headless --convert-to pdf ──► .pdf
.pdf  ──► pdftoppm -png -r 150 ──► page-1.png, page-2.png ...
      ──► MinIO ──► SetlistItem{ type: PRESENTATION, presentation: { pages: [...] } }
```

Показ: кожна сторінка = слайд, навігація тими самими клавішами.

---

## 13. Безпека, ролі, ліцензування

### 13.1 Ролі

| Дія                         | ADMIN | EDITOR | OPERATOR |
| --------------------------- | :---: | :----: | :------: |
| Керувати командою           |  ✅   |   ❌   |    ❌    |
| Імпорт / редагування пісень |  ✅   |   ✅   |    ❌    |
| Сетлісти, теми, медіа       |  ✅   |   ✅   |    ❌    |
| Керування показом           |  ✅   |   ✅   |    ✅    |

### 13.2 Безпека

- Екран (`/display`) приймає тільки стан, команд не відправляє; для доступу достатньо коду кімнати.
- Пульт і remote потребують авторизації (або одноразового токена з QR-коду з TTL 12 год).
- Завантаження: перевірка MIME, ліміт розміру (фото 20 МБ, відео 200 МБ, презентації 50 МБ).
- Захист від SSRF у парсері URL: заборонити приватні IP (10.x, 192.168.x, 127.x, 169.254.x), тільки http/https.
- API-ключі ШІ лише на сервері / у worker.
- Rate-limit на `/import/*` (напр. 30 / год на команду).

### 13.3 Ліцензування текстів

- Тексти пісень захищені авторським правом. Бібліотека **приватна для команди**, без публічного каталогу чи API.
- Поле `ccliNumber` у пісні + вивід рядка ліцензії на останньому слайді (опційно).
- Рекомендовано: церковна ліцензія (напр. CCLI) для показу на служіннях.
- Парсинг лише поштучно за запитом користувача, з повагою до `robots.txt` і умов сайтів.

---

## 14. Інфраструктура та деплой

### 14.1 docker-compose.yml (скорочено)

```yaml
services:
  postgres:
    image: postgres:16
    environment:
      POSTGRES_DB: slides
      POSTGRES_USER: slides
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes: [pgdata:/var/lib/postgresql/data]

  redis:
    image: redis:7
    volumes: [redisdata:/data]

  minio:
    image: minio/minio
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: ${S3_ACCESS_KEY}
      MINIO_ROOT_PASSWORD: ${S3_SECRET_KEY}
    volumes: [miniodata:/data]

  api:
    build: { context: .., dockerfile: apps/api/Dockerfile }
    env_file: ../.env
    depends_on: [postgres, redis, minio]

  worker:
    build: { context: .., dockerfile: apps/worker/Dockerfile } # база: mcr.microsoft.com/playwright + libreoffice + poppler-utils
    env_file: ../.env
    depends_on: [redis, minio]

  web:
    build: { context: .., dockerfile: apps/web/Dockerfile }
    env_file: ../.env
    depends_on: [api]

  caddy:
    image: caddy:2
    ports: ['80:80', '443:443']
    volumes: [./Caddyfile:/etc/caddy/Caddyfile]
    depends_on: [web, api]

volumes: { pgdata: {}, redisdata: {}, miniodata: {} }
```

### 14.2 Caddyfile

```
slides.example.com {
  handle /api/*       { reverse_proxy api:3001 }
  handle /socket.io/* { reverse_proxy api:3001 }
  handle              { reverse_proxy web:3000 }
}
```

### 14.3 Варіанти розміщення

| Варіант                                     | Коли                                                 |
| ------------------------------------------- | ---------------------------------------------------- |
| VPS (Hetzner / DigitalOcean), 2 vCPU / 4 GB | основний, з доступом звідусіль                       |
| Міні-ПК у церкві + Docker                   | якщо інтернет нестабільний, усе в локальній мережі   |
| Гібрид                                      | хмара для бібліотеки + PWA-кеш на ноутбуці оператора |

---

## 15. Змінні оточення

```env
# .env.example
NODE_ENV=development
APP_URL=http://localhost:3000
API_URL=http://localhost:3001

DATABASE_URL=postgresql://slides:slides@localhost:5432/slides
REDIS_URL=redis://localhost:6379

S3_ENDPOINT=http://localhost:9000
S3_BUCKET=slides
S3_ACCESS_KEY=minio
S3_SECRET_KEY=minio12345
POSTGRES_PASSWORD=slides

AUTH_SECRET=change-me
AI_PROVIDER=openai            # openai | anthropic
AI_API_KEY=
AI_MODEL=

SCRAPER_USER_AGENT="WorshipSlidesBot/1.0 (+contact@example.com)"
SCRAPER_RATE_LIMIT_MS=3000
IMPORT_MAX_CHARS=12000
```

---

## 16. Roadmap з чеклістами

### Етап 0 — Каркас (1 день)

- [ ] Монорепо: pnpm + Turborepo, `apps/web`, `apps/api`, `apps/worker`, `packages/*`
- [ ] Docker Compose dev: postgres, redis, minio
- [ ] Prisma schema + перша міграція + seed (1 команда, 1 тема)
- [ ] `packages/shared`: zod-схеми ParsedSong, Theme, LiveState, events
- [ ] ESLint + Prettier + Vitest

### Етап 1 — MVP «текст → екран» (3–5 днів)

- [ ] `packages/slide-engine`: `splitSection`, `buildDeck` + тести
- [ ] Імпорт вставленим текстом → ШІ → ParsedSong
- [ ] Сторінка рев'ю + збереження пісні
- [ ] `SlideRenderer` (фон-колір, текст, auto-fit)
- [ ] Socket.IO gateway: кімнати, `control:*`, `state:*`
- [ ] Пульт: список слайдів, клік = показ, стрілки, `B`
- [ ] Екран: фулскрін, reconnect з `state:full`
- [ ] ✅ Критерій: вставив текст → через 30 с показуєш на другому вікні

### Етап 2 — Парсинг URL, сетлісти, теми (1–2 тижні)

- [ ] BullMQ + worker, `import:progress`
- [ ] Playwright + Readability + pre-clean (акорди)
- [ ] SSRF-захист, robots.txt, rate-limit, кеш
- [ ] 2–3 адаптери для найпотрібніших сайтів
- [ ] Бібліотека пісень + пошук (Postgres `tsvector` / `pg_trgm`)
- [ ] Сетлісти з drag&drop, `orderOverride`
- [ ] Теми + завантаження фото-фонів у MinIO
- [ ] Гарячі клавіші повністю, режими LOGO / CLEAR_TEXT

### Етап 3 — Експорт і презентації (1 тиждень)

- [ ] Експорт PPTX (pptxgenjs)
- [ ] Сторінка `/print` + експорт PDF
- [ ] Імпорт PPTX/PDF → PNG → елемент сетліста
- [ ] Відео-фони (loop, без перезапуску)

### Етап 4 — Зручність і надійність (1–2 тижні)

- [ ] Remote-пульт з телефона + QR
- [ ] PWA + передзавантаження сетліста, BroadcastChannel-фолбек
- [ ] Auth + ролі + команди
- [ ] Прод-деплой: Caddy, HTTPS, бекапи Postgres (cron `pg_dump`)
- [ ] E2E-тести Playwright: імпорт → сетлист → показ

### Ідеї на потім

- Автопереклад / двомовні слайди (оригінал + переклад)
- Таймер / зворотний відлік перед служінням
- Stage display (екран для музикантів з акордами і наступним рядком)
- Інтеграція з OBS (browser source = `/display/:roomId?transparent=1`)

---

## 17. Швидкий старт (команди)

```bash
# 1. Монорепо
mkdir worship-slides && cd worship-slides
pnpm init
printf "packages:\n  - 'apps/*'\n  - 'packages/*'\n" > pnpm-workspace.yaml
pnpm add -D turbo typescript @types/node -w

# 2. Застосунки
pnpm dlx create-next-app@latest apps/web --ts --tailwind --app --eslint --src-dir=false --import-alias "@/*"
pnpm dlx @nestjs/cli new apps/api --package-manager pnpm --skip-git
mkdir -p apps/worker/src packages/shared packages/slide-engine packages/db

# 3. Залежності
pnpm --filter api add @nestjs/platform-fastify @nestjs/websockets @nestjs/platform-socket.io socket.io bullmq ioredis zod
pnpm --filter web add socket.io-client zustand @tanstack/react-query @dnd-kit/core @dnd-kit/sortable lucide-react zod
pnpm --filter web dlx shadcn@latest init
pnpm --filter worker add bullmq ioredis playwright @mozilla/readability jsdom pptxgenjs mammoth pdf-parse robots-parser openai zod
pnpm --filter db add -D prisma && pnpm --filter db add @prisma/client

# 4. Інфраструктура
docker compose -f docker/docker-compose.dev.yml up -d
cp .env.example .env

# 5. БД
cd packages/db && pnpm prisma migrate dev --name init && cd ../..

# 6. Запуск
pnpm turbo dev
```

---

## 18. Ризики та рішення

| Ризик                             | Вплив              | Рішення                                                                         |
| --------------------------------- | ------------------ | ------------------------------------------------------------------------------- |
| Сайт змінив верстку               | адаптер ламається  | ШІ-фолбек через Readability; моніторинг помилок імпорту                         |
| Сайт блокує скрапінг / Cloudflare | немає імпорту      | імпорт вставленим текстом завжди доступний                                      |
| ШІ помилився в розмітці           | неправильні слайди | обов'язковий крок рев'ю + warnings + confidence                                 |
| ШІ змінив слова                   | спотворений текст  | промпт «не змінюй слова» + перевірка: нормалізований текст входу ⊇ текст виходу |
| Нема інтернету на служінні        | показ зупиняється  | PWA-кеш + BroadcastChannel                                                      |
| Екран відвалився                  | чорний проектор    | auto-reconnect + `state:full` + індикатор на пульті                             |
| Витрати на ШІ                     | гроші              | кеш за хешем, евристичний парсер для простих випадків, дешева модель            |
| Авторські права на тексти         | юридичний ризик    | приватна бібліотека, поштучний імпорт, церковна ліцензія                        |
