import { describe, expect, it } from 'vitest';
import type { Env } from '@ws/config';
import { AiUnavailableError, createAiClient, FallbackClient, type AiClient } from '../client';

const env = (extra: Partial<Env>) =>
  ({ AI_PROVIDER: 'gemini', AI_API_KEY: '', AI_MODEL: '', ...extra }) as Env;

describe('Gemini', () => {
  it('без ключа ШІ вимкнено', () => {
    delete process.env.GEMINI_API_KEY;
    expect(createAiClient(env({}))).toBeNull();
  });
  it('з ключем — Gemini і модель за замовчуванням або своя', () => {
    expect(createAiClient(env({ AI_API_KEY: 'k' }))).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });
    expect(createAiClient(env({ AI_API_KEY: 'k', AI_MODEL: 'gemini-3.5-flash-lite' }))?.model).toBe(
      'gemini-3.5-flash-lite',
    );
  });
  it('основна модель перевантажена — відповідає запасна', async () => {
    let calls = 0;
    const busy = {
      provider: 'gemini',
      model: 'a',
      json: async () => {
        calls++;
        throw new AiUnavailableError('503');
      },
    } as AiClient;
    const backup = { provider: 'gemini', model: 'b', json: async () => ({ data: 1, raw: '1' }) };
    const client = new FallbackClient(busy, backup as never);
    expect(await client.json({} as never)).toEqual({ data: 1, raw: '1' });
    expect(client.model).toBe('a');
    // наступний запит одразу йде до запасної
    await client.json({} as never);
    expect(calls).toBe(1);
  });
});
