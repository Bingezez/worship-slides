import { z } from 'zod';
import { AudioCueZ, SetlistIntroZ, StageNotesZ, YoutubeRefZ } from './audio';
import { ScriptureZ } from './bible';
import { ProfileBadgeZ } from './profile';
import { MediaRefZ, ThemeOverrideZ } from './theme';

export const ITEM_TYPES = [
  'SONG',
  'SCRIPTURE',
  'PRESENTATION',
  'VIDEO',
  'TEXT',
  'COUNTDOWN',
  'BLANK',
  'AUDIO',
  'HEADER',
  'IMAGE',
] as const;
export const ItemTypeZ = z.enum(ITEM_TYPES);
export type ItemType = z.infer<typeof ItemTypeZ>;

export const PresentationZ = z.object({
  name: z.string(),
  /** Ключі сторінок у сховищі (на вході) або URL (у відповіді API). */
  pages: z.array(z.string()).min(1),
});
export type Presentation = z.infer<typeof PresentationZ>;

export const SetlistItemInputZ = z.object({
  /** id наявного елемента; нові елементи передаються без id. */
  id: z.string().optional(),
  type: ItemTypeZ,
  songId: z.string().nullable().optional(),
  themeId: z.string().nullable().optional(),
  orderOverride: z.array(z.string()).optional(),
  /** Для PRESENTATION: id завершеного завдання імпорту презентації. */
  presentationJobId: z.string().nullable().optional(),
  /** Для VIDEO: відео з бібліотеки фонів. */
  mediaId: z.string().nullable().optional(),
  title: z.string().trim().max(200).nullable().optional(),
  text: z.string().max(5000).nullable().optional(),
  /** Для COUNTDOWN: момент, до якого йде відлік (ISO). */
  countdownTo: z.string().nullable().optional(),
  /** Стиль цього елемента поверх теми (фон, розмір, позиція…). */
  style: ThemeOverrideZ.nullable().optional(),
  /** Для SCRIPTURE: переклад і посилання. */
  scripture: ScriptureZ.nullable().optional(),
  audio: AudioCueZ.nullable().optional(),
  /** Копія наявної презентації (сторінки — адреси з відповіді API). */
  presentation: PresentationZ.nullable().optional(),
  /** Запланована тривалість, секунди. */
  duration: z.number().int().min(0).max(86400).nullable().optional(),
  /** Закреслено: у показ не потрапляє. */
  skipped: z.boolean().optional(),
  /** TEXT без тексту: показувати назву на екрані (інакше лише фон). */
  showTitle: z.boolean().optional(),
  /** Для SONG: зсув тональності акордів у півтонах. */
  transpose: z.number().int().min(-11).max(11).optional(),
  /** Для SONG: показувати акорди цієї пісні співакам. */
  showChords: z.boolean().optional(),
  /** Для VIDEO: відео прямо з YouTube замість файлу з медіатеки. */
  youtube: YoutubeRefZ.nullable().optional(),
  /** Підказки й ноти для екрана співаків. */
  stage: StageNotesZ.nullable().optional(),
});
export type SetlistItemInput = z.infer<typeof SetlistItemInputZ>;

export const SetlistItemsInputZ = z.object({
  items: z.array(SetlistItemInputZ).max(200),
  /** Яку версію пунктів бачив редактор: якщо її вже змінили деінде, збереження відхиляється. */
  baseRevision: z.number().int().optional(),
});
export type SetlistItemsInput = z.infer<typeof SetlistItemsInputZ>;

export const SetlistCreateZ = z.object({
  name: z.string().trim().min(1, 'Вкажіть назву').max(200),
  date: z.string().min(1), // ISO
  /** Тип служіння (профіль); null = без типу. */
  profileId: z.string().nullable().optional(),
});
export type SetlistCreate = z.infer<typeof SetlistCreateZ>;
export const SetlistUpdateZ = SetlistCreateZ.partial().extend({
  intro: SetlistIntroZ.nullable().optional(),
});
export const SetlistDuplicateZ = SetlistCreateZ.partial().extend({
  /** true — зберегти копію як шаблон. */
  asTemplate: z.boolean().optional(),
});
export type SetlistDuplicate = z.infer<typeof SetlistDuplicateZ>;
export type SetlistUpdate = z.infer<typeof SetlistUpdateZ>;

/** Пересунути пункт: одразу після afterId; null — на початок. */
export const SetlistMoveZ = z.object({
  itemId: z.string().min(1),
  afterId: z.string().min(1).nullable(),
});
export type SetlistMove = z.infer<typeof SetlistMoveZ>;

export const SetlistItemZ = z.object({
  id: z.string(),
  position: z.number().int(),
  type: ItemTypeZ,
  songId: z.string().nullable(),
  song: z
    .object({
      id: z.string(),
      title: z.string(),
      author: z.string().nullable(),
      key: z.string().nullable(),
      hasChords: z.boolean().default(false),
      order: z.array(z.string()),
      sections: z.array(z.object({ code: z.string(), label: z.string() })),
    })
    .nullable(),
  themeId: z.string().nullable(),
  orderOverride: z.array(z.string()),
  presentation: PresentationZ.nullable(),
  media: MediaRefZ.extend({ name: z.string() }).nullable(),
  title: z.string().nullable(),
  text: z.string().nullable(),
  countdownTo: z.string().nullable(),
  style: ThemeOverrideZ.nullable(),
  scripture: ScriptureZ.nullable(),
  audio: AudioCueZ.nullable().default(null),
  duration: z.number().int().nullable().default(null),
  skipped: z.boolean().default(false),
  showTitle: z.boolean().default(true),
  stage: StageNotesZ.nullable().default(null),
  youtube: YoutubeRefZ.nullable().default(null),
  transpose: z.number().int().default(0),
  showChords: z.boolean().default(true),
});
export type SetlistItem = z.infer<typeof SetlistItemZ>;

export const SetlistSummaryZ = z.object({
  id: z.string(),
  name: z.string(),
  date: z.string(),
  itemCount: z.number().int(),
  isTemplate: z.boolean().default(false),
  profile: ProfileBadgeZ.nullable(),
  createdAt: z.string(),
});
export type SetlistSummary = z.infer<typeof SetlistSummaryZ>;

export const SetlistZ = z.object({
  id: z.string(),
  name: z.string(),
  date: z.string(),
  profile: ProfileBadgeZ.nullable(),
  isTemplate: z.boolean().default(false),
  intro: SetlistIntroZ.nullable().default(null),
  revision: z.number().int().default(0),
  items: z.array(SetlistItemZ),
  createdAt: z.string(),
});
export type Setlist = z.infer<typeof SetlistZ>;
