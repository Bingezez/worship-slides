import { z } from 'zod';
import { MediaRefZ } from './theme';

/**
 * Тип служіння (недільне, молодіжне, молитовне…): назва за замовчуванням, день і час,
 * своя тема, логотип і текст стартового слайда.
 */
const HexColorZ = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Колір у форматі #RRGGBB');

export const ServiceProfileFieldsZ = z.object({
  name: z.string().trim().min(1, 'Вкажіть назву').max(80),
  /** 0 = неділя … 6 = субота; null = без розкладу. */
  weekday: z.number().int().min(0).max(6).nullable(),
  /** «10:00»; null = без часу. */
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Час у форматі ГГ:ХХ')
    .nullable(),
  themeId: z.string().nullable(),
  logoMediaId: z.string().nullable(),
  startSlideText: z.string().trim().max(120).nullable(),
  color: HexColorZ,
});
export type ServiceProfileFields = z.infer<typeof ServiceProfileFieldsZ>;

export const ServiceProfileCreateZ = ServiceProfileFieldsZ.partial().required({ name: true });
export type ServiceProfileCreate = z.infer<typeof ServiceProfileCreateZ>;
export const ServiceProfileUpdateZ = ServiceProfileFieldsZ.partial();
export type ServiceProfileUpdate = z.infer<typeof ServiceProfileUpdateZ>;

export const ServiceProfileZ = ServiceProfileFieldsZ.extend({
  id: z.string(),
  position: z.number().int(),
  logo: MediaRefZ.nullable(),
});
export type ServiceProfile = z.infer<typeof ServiceProfileZ>;

/** Скорочення для списків: позначка типу служіння. */
export const ProfileBadgeZ = z.object({ id: z.string(), name: z.string(), color: z.string() });
export type ProfileBadge = z.infer<typeof ProfileBadgeZ>;

export const WEEKDAYS_UK = [
  'Неділя',
  'Понеділок',
  'Вівторок',
  'Середа',
  'Четвер',
  'Пʼятниця',
  'Субота',
];

/** Найближча дата служіння за розкладом профілю (сьогодні, якщо час ще не минув). */
export function nextOccurrence(
  profile: Pick<ServiceProfile, 'weekday' | 'time'>,
  now = new Date(),
): Date {
  const [h, m] = (profile.time ?? '10:00').split(':').map(Number);
  const date = new Date(now);
  date.setSeconds(0, 0);
  date.setHours(h ?? 10, m ?? 0);
  if (profile.weekday === null) {
    if (date <= now) date.setDate(date.getDate() + 1);
    return date;
  }
  const delta = (profile.weekday - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + delta);
  if (delta === 0 && date <= now) date.setDate(date.getDate() + 7);
  return date;
}
