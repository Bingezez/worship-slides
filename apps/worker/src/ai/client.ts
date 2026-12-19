// Клієнт ШІ зі structured output: один інтерфейс, три провайдери (AI_PROVIDER).
// Gemini працює через свій OpenAI-сумісний вхід, тому окремий SDK не потрібен.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import { isAiConfigured, type Env } from '@ws/config';

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

export type JsonRequest<S extends z.ZodType> = {
  system: string;
  messages: ChatTurn[];
  /** Схема без обмежень min/max — їх перевіряє наш код після відповіді. */
  schema: S;
  schemaName: string;
};

export interface AiClient {
  readonly provider: 'anthropic' | 'openai' | 'gemini';
  readonly model: string;
  /** Повертає об'єкт за схемою (structured output) і його сирий JSON. */
  json<S extends z.ZodType>(req: JsonRequest<S>): Promise<{ data: z.infer<S>; raw: string }>;
}

/** ШІ відмовився або обірвав відповідь — викликач переходить на евристичний парсер. */
export class AiUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'AiUnavailableError';
  }
}

// «Дешева модель» з розділу 18. Якість вища на claude-opus-5-5 — задається через AI_MODEL.
const DEFAULT_MODELS = {
  anthropic: 'claude-haiku-4-5',
  openai: 'gpt-5-mini',
  gemini: 'gemini-3.8-flash',
} as const;
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
const MAX_OUTPUT_TOKENS = 16_000;
const TIMEOUT_MS = 120_000;

class AnthropicClient implements AiClient {
  readonly provider = 'anthropic';
  private readonly client: Anthropic;

  constructor(
    apiKey: string | undefined,
    readonly model: string,
  ) {
    // Без apiKey SDK сам бере ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN з оточення.
    this.client = new Anthropic({ ...(apiKey ? { apiKey } : {}), timeout: TIMEOUT_MS });
  }

  async json<S extends z.ZodType>(req: JsonRequest<S>): Promise<{ data: z.infer<S>; raw: string }> {
    try {
      const response = await this.client.messages.parse({
        model: this.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: req.system,
        messages: req.messages,
        output_config: { format: zodOutputFormat(req.schema) },
        // temperature приймають лише моделі Haiku; новіші моделі відхиляють параметр.
        ...(this.model.startsWith('claude-haiku') ? { temperature: 0 } : {}),
      });
      if (response.stop_reason === 'refusal') {
        throw new AiUnavailableError('Модель відмовилася обробляти цей текст');
      }
      if (response.stop_reason === 'max_tokens' || response.parsed_output == null) {
        throw new AiUnavailableError('Модель повернула неповну відповідь');
      }
      const raw = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      return { data: response.parsed_output as z.infer<S>, raw };
    } catch (err) {
      if (err instanceof AiUnavailableError) throw err;
      if (err instanceof Anthropic.AuthenticationError) {
        throw new AiUnavailableError('Невірний ключ API (AI_API_KEY)', { cause: err });
      }
      if (err instanceof Anthropic.RateLimitError) {
        throw new AiUnavailableError('Перевищено ліміт запитів до ШІ', { cause: err });
      }
      if (err instanceof Anthropic.APIError) {
        throw new AiUnavailableError(`Помилка API ШІ (${err.status ?? 'мережа'})`, { cause: err });
      }
      throw err;
    }
  }
}

export class OpenAiClient implements AiClient {
  private readonly client: OpenAI;

  constructor(
    apiKey: string | undefined,
    readonly model: string,
    readonly provider: 'openai' | 'gemini' = 'openai',
    /** Скільки чекати відповіді; повторів не робимо, коли є запасна модель. */
    limits: { timeout: number; maxRetries?: number } = { timeout: TIMEOUT_MS },
  ) {
    this.client = new OpenAI({
      ...(apiKey ? { apiKey } : {}),
      ...(provider === 'gemini' ? { baseURL: GEMINI_BASE_URL } : {}),
      ...limits,
    });
  }

  async json<S extends z.ZodType>(req: JsonRequest<S>): Promise<{ data: z.infer<S>; raw: string }> {
    try {
      const completion = await this.client.chat.completions.parse({
        model: this.model,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
        response_format: zodResponseFormat(req.schema, req.schemaName),
      });
      const message = completion.choices[0]?.message;
      if (!message || message.refusal) {
        throw new AiUnavailableError('Модель відмовилася обробляти цей текст');
      }
      if (message.parsed == null)
        throw new AiUnavailableError('Модель повернула неповну відповідь');
      return { data: message.parsed as z.infer<S>, raw: message.content ?? '' };
    } catch (err) {
      if (err instanceof AiUnavailableError) throw err;
      if (err instanceof OpenAI.AuthenticationError) {
        throw new AiUnavailableError('Невірний ключ API (AI_API_KEY)', { cause: err });
      }
      if (err instanceof OpenAI.RateLimitError) {
        throw new AiUnavailableError('Перевищено ліміт запитів до ШІ', { cause: err });
      }
      if (err instanceof OpenAI.APIError) {
        throw new AiUnavailableError(`Помилка API ШІ (${err.status ?? 'мережа'})`, { cause: err });
      }
      throw err;
    }
  }
}

/** Запасна модель Gemini, коли основна перевантажена (помилка 503 чи ліміт). */
export const GEMINI_BACKUP_MODEL = 'gemini-3.5-flash-lite';

const PRIMARY_PAUSE_MS = 10 * 60_000;

/** Якщо основна модель недоступна, той самий запит іде до запасної. */
export class FallbackClient implements AiClient {
  readonly provider: AiClient['provider'];
  readonly model: string;
  private skipPrimaryUntil = 0;

  constructor(
    private readonly primary: AiClient,
    private readonly backup: AiClient,
  ) {
    this.provider = primary.provider;
    this.model = primary.model;
  }

  async json<S extends z.ZodType>(req: JsonRequest<S>): Promise<{ data: z.infer<S>; raw: string }> {
    // Основна щойно не відповіла — кілька хвилин не чекаємо на неї знову.
    if (Date.now() < this.skipPrimaryUntil) return this.backup.json(req);
    try {
      return await this.primary.json(req);
    } catch (err) {
      if (!(err instanceof AiUnavailableError)) throw err;
      this.skipPrimaryUntil = Date.now() + PRIMARY_PAUSE_MS;
      return this.backup.json(req);
    }
  }
}

/** null, якщо ключа немає: тоді імпорт працює на евристичному парсері. */
export function createAiClient(env: Env): AiClient | null {
  if (!isAiConfigured(env)) return null;
  const model = env.AI_MODEL || DEFAULT_MODELS[env.AI_PROVIDER];
  if (env.AI_PROVIDER === 'gemini') {
    const key = env.AI_API_KEY || process.env.GEMINI_API_KEY;
    // Перевантажена модель може мовчати хвилинами — чекаємо недовго й переходимо на запасну.
    const primary = new OpenAiClient(key, model, 'gemini', { timeout: 20_000, maxRetries: 0 });
    return model === GEMINI_BACKUP_MODEL
      ? primary
      : new FallbackClient(
          primary,
          new OpenAiClient(key, GEMINI_BACKUP_MODEL, 'gemini', { timeout: 60_000 }),
        );
  }
  const apiKey = env.AI_API_KEY || undefined;
  return env.AI_PROVIDER === 'anthropic'
    ? new AnthropicClient(apiKey, model)
    : new OpenAiClient(apiKey, model);
}
