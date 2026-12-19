import { createHmac, timingSafeEqual } from 'node:crypto';

/** HMAC-SHA256 підпис довільного рядка (hex). */
export function signValue(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Компактний підписаний токен `<payload base64url>.<hmac>` із терміном дії.
 * Використовується для QR-пульта, друку (PDF) та підписаних посилань.
 */
export function signToken<T extends Record<string, unknown>>(
  secret: string,
  payload: T,
  ttlSeconds: number,
): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
  ).toString('base64url');
  return `${body}.${signValue(secret, body)}`;
}

/** Повертає payload або null, якщо підпис хибний чи термін минув. */
export function verifyToken<T extends Record<string, unknown>>(
  secret: string,
  token: string | undefined | null,
): (T & { exp: number }) | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqual(sig, signValue(secret, body))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & {
      exp: number;
    };
    if (typeof payload.exp !== 'number' || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}
