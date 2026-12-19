import { z } from 'zod';
import { DEFAULT_STAGE, SetlistIntroZ, StageOptionsZ } from './audio';
import { MediaRefZ } from './theme';

export const ROLES = ['ADMIN', 'EDITOR', 'OPERATOR'] as const;
export const RoleZ = z.enum(ROLES);
export type Role = z.infer<typeof RoleZ>;

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Адміністратор',
  EDITOR: 'Редактор',
  OPERATOR: 'Оператор',
};

const EmailZ = z.string().trim().toLowerCase().email('Некоректна адреса пошти').max(200);
const PasswordZ = z.string().min(8, 'Пароль має містити щонайменше 8 символів').max(200);

export const RegisterZ = z.object({
  email: EmailZ,
  password: PasswordZ,
  name: z.string().trim().min(1, "Вкажіть ім'я").max(120),
  teamName: z.string().trim().min(1, 'Вкажіть назву церкви або команди').max(120),
});
export type Register = z.infer<typeof RegisterZ>;

export const LoginZ = z.object({ email: EmailZ, password: z.string().min(1).max(200) });
export type Login = z.infer<typeof LoginZ>;

export const TeamZ = z.object({
  id: z.string(),
  name: z.string(),
  roomCode: z.string(),
  defaultThemeId: z.string().nullable(),
  logoMediaId: z.string().nullable(),
  logoUrl: z.string().nullable(),
  showCcli: z.boolean(),
  startSlide: z.boolean(),
  startSlideText: z.string().nullable(),
  /** Статичні слайди після титульного (зображення з бібліотеки), у порядку показу. */
  startSlideMedia: z.array(MediaRefZ.extend({ name: z.string() })),
  stage: StageOptionsZ.default(DEFAULT_STAGE),
  /** Спільний вступ для всіх програм; null — старий вигляд (стартовий слайд). */
  intro: SetlistIntroZ.nullable().default(null),
});
export type Team = z.infer<typeof TeamZ>;

export const TeamUpdateZ = z
  .object({
    name: z.string().trim().min(1).max(120),
    defaultThemeId: z.string().nullable(),
    logoMediaId: z.string().nullable(),
    showCcli: z.boolean(),
    startSlide: z.boolean(),
    startSlideText: z.string().trim().max(200).nullable(),
    startSlideMediaIds: z.array(z.string()).max(20),
    stage: StageOptionsZ,
    intro: SetlistIntroZ.nullable(),
  })
  .partial();
export type TeamUpdate = z.infer<typeof TeamUpdateZ>;

export const MeZ = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string().nullable() }),
  team: TeamZ,
  role: RoleZ,
  /** Чи налаштовано ШІ на сервері (інакше імпорт працює евристично). */
  aiEnabled: z.boolean(),
});
export type Me = z.infer<typeof MeZ>;

export const MemberZ = z.object({
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  role: RoleZ,
});
export type Member = z.infer<typeof MemberZ>;

export const MemberCreateZ = z.object({
  email: EmailZ,
  name: z.string().trim().min(1).max(120),
  role: RoleZ,
  password: PasswordZ,
});
export type MemberCreate = z.infer<typeof MemberCreateZ>;

export const MemberUpdateZ = z.object({ role: RoleZ });
export type MemberUpdate = z.infer<typeof MemberUpdateZ>;
