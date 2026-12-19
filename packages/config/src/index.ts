import { existsSync } from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

/** Шукає корінь монорепо (каталог із pnpm-workspace.yaml), піднімаючись угору. */
export function findRepoRoot(start: string = process.cwd()): string {
  let dir = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optionalString = z.preprocess(emptyToUndefined, z.string().optional());
const url = (fallback: string) =>
  z.preprocess(emptyToUndefined, z.string().url().default(fallback));
const int = (fallback: number) =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().default(fallback));

const EnvZ = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_URL: url('http://localhost:3000'),
  API_URL: url('http://localhost:3001'),
  API_PORT: int(3001),
  INTERNAL_WEB_URL: optionalString,
  INTERNAL_API_URL: optionalString,

  DATABASE_URL: z.string().min(1, 'DATABASE_URL не задано'),
  REDIS_URL: url('redis://localhost:6379'),

  STORAGE_DRIVER: z.preprocess(emptyToUndefined, z.enum(['local', 's3']).default('local')),
  STORAGE_LOCAL_DIR: z.preprocess(emptyToUndefined, z.string().default('.data/storage')),
  S3_ENDPOINT: optionalString,
  S3_REGION: z.preprocess(emptyToUndefined, z.string().default('us-east-1')),
  S3_BUCKET: z.preprocess(emptyToUndefined, z.string().default('slides')),
  S3_ACCESS_KEY: optionalString,
  S3_SECRET_KEY: optionalString,

  AUTH_SECRET: z.string().min(8, 'AUTH_SECRET має містити щонайменше 8 символів'),

  AI_PROVIDER: z.preprocess(
    emptyToUndefined,
    z.enum(['openai', 'anthropic', 'gemini']).default('openai'),
  ),
  AI_API_KEY: z.string().default(''),
  AI_MODEL: z.string().default(''),

  SCRAPER_USER_AGENT: z.preprocess(
    emptyToUndefined,
    z.string().default('WorshipSlidesBot/1.0 (+contact@example.com)'),
  ),
  SCRAPER_RATE_LIMIT_MS: int(3000),
  IMPORT_MAX_CHARS: int(12_000),
  IMPORT_RATE_LIMIT_PER_HOUR: int(30),
  /** Чи можна створювати нові команди (на публічному сервері — false). */
  ALLOW_REGISTRATION: z.preprocess(
    emptyToUndefined,
    z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
  ),
  /** Одноразовий ключ для перенесення файлів на новий сервер; порожньо = вимкнено. */
  RESTORE_TOKEN: optionalString,
  /** Програма yt-dlp для аудіо з YouTube (шлях або назва команди). */
  YTDLP_PATH: z.preprocess(emptyToUndefined, z.string().default('yt-dlp')),
  /** Бот, який приймає аудіо з Telegram; порожньо = вимкнено. */
  TELEGRAM_BOT_TOKEN: optionalString,
  /** Чим конвертувати PPTX: auto = LibreOffice → PowerPoint (macOS) → вбудований рендерер. */
  PPTX_CONVERTER: z.preprocess(
    emptyToUndefined,
    z.enum(['auto', 'libreoffice', 'powerpoint', 'builtin']).default('auto'),
  ),
});

export type Env = z.infer<typeof EnvZ> & {
  /** Абсолютний шлях до кореня монорепо. */
  REPO_ROOT: string;
  /** Адреса web, за якою його бачить worker (для PDF-експорту). */
  WEB_INTERNAL: string;
  /** Адреса API, за якою його бачить worker. */
  API_INTERNAL: string;
};

let cached: Env | undefined;

/** Завантажує .env з кореня монорепо та перевіряє змінні оточення. */
export function loadEnv(): Env {
  if (cached) return cached;
  const root = findRepoRoot();
  loadDotenv({ path: path.join(root, '.env'), quiet: true });

  const parsed = EnvZ.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Некоректні змінні оточення (.env):\n${details}`);
  }
  const env = parsed.data;
  if (
    env.NODE_ENV === 'production' &&
    (env.AUTH_SECRET.startsWith('change-me') || env.AUTH_SECRET.length < 32)
  ) {
    throw new Error('AUTH_SECRET: замініть значення за замовчуванням на довгий випадковий рядок');
  }

  cached = {
    ...env,
    REPO_ROOT: root,
    STORAGE_LOCAL_DIR: path.resolve(root, env.STORAGE_LOCAL_DIR),
    WEB_INTERNAL: env.INTERNAL_WEB_URL ?? env.APP_URL,
    API_INTERNAL: env.INTERNAL_API_URL ?? env.API_URL,
  };
  return cached;
}

/** Чи є ключ для ШІ (свій або стандартна змінна SDK). */
export function isAiConfigured(env: Env): boolean {
  if (env.AI_API_KEY) return true;
  if (env.AI_PROVIDER === 'gemini') return Boolean(process.env.GEMINI_API_KEY);
  return env.AI_PROVIDER === 'anthropic'
    ? Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
    : Boolean(process.env.OPENAI_API_KEY);
}

export { signToken, verifyToken, signValue } from './tokens';
