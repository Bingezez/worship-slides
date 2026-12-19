import { describe, expect, it, vi } from 'vitest';
import { signToken, verifyToken } from '../tokens';

describe('signToken / verifyToken', () => {
  it('повертає payload для чинного токена', () => {
    const token = signToken('secret', { t: 'remote', room: 'ABC123' }, 60);
    expect(verifyToken('secret', token)).toMatchObject({ t: 'remote', room: 'ABC123' });
  });

  it('відхиляє інший секрет, підроблений payload і сміття', () => {
    const token = signToken('secret', { a: 1 }, 60);
    expect(verifyToken('other', token)).toBeNull();
    const [, sig] = token.split('.');
    const forged = `${Buffer.from(JSON.stringify({ a: 2, exp: 9e9 })).toString('base64url')}.${sig}`;
    expect(verifyToken('secret', forged)).toBeNull();
    expect(verifyToken('secret', 'garbage')).toBeNull();
    expect(verifyToken('secret', undefined)).toBeNull();
  });

  it('відхиляє прострочений токен', () => {
    vi.useFakeTimers();
    const token = signToken('secret', { a: 1 }, 10);
    vi.advanceTimersByTime(11_000);
    expect(verifyToken('secret', token)).toBeNull();
    vi.useRealTimers();
  });
});
