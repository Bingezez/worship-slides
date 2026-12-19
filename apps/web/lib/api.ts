import type { z } from 'zod';
import { API_BASE } from './config';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues: Array<{ path: string; message: string }> = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<S extends z.ZodType | undefined>(
  method: string,
  path: string,
  body: unknown,
  schema: S,
): Promise<S extends z.ZodType ? z.output<S> : void> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Немає зв’язку із сервером', 0);
  }

  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as {
      message?: string | string[];
      issues?: ApiError['issues'];
    } | null;
    const message = Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
    throw new ApiError(message || `Помилка сервера (${res.status})`, res.status, data?.issues);
  }

  type Result = S extends z.ZodType ? z.output<S> : void;
  if (!schema) return undefined as Result;
  // Відповіді валідуються тими самими zod-схемами, що й на сервері.
  return schema.parse(await res.json()) as Result;
}

export const api = {
  get: <S extends z.ZodType>(path: string, schema: S) => request('GET', path, undefined, schema),
  post: <S extends z.ZodType | undefined = undefined>(path: string, body?: unknown, schema?: S) =>
    request('POST', path, body ?? {}, schema as S),
  put: <S extends z.ZodType | undefined = undefined>(path: string, body: unknown, schema?: S) =>
    request('PUT', path, body, schema as S),
  patch: <S extends z.ZodType | undefined = undefined>(path: string, body: unknown, schema?: S) =>
    request('PATCH', path, body, schema as S),
  del: (path: string) => request('DELETE', path, undefined, undefined),
};

export function errorMessage(err: unknown, fallback = 'Щось пішло не так'): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
