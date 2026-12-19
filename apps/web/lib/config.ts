/**
 * Origin API для з'єднань, що йдуть повз проксі Next: Socket.IO та завантаження файлів.
 * - задано NEXT_PUBLIC_API_ORIGIN → беремо його;
 * - розробка (web на :3000) → той самий хост, порт API (3001);
 * - продакшен за Caddy → той самий origin.
 */
export function apiOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_API_ORIGIN;
  if (configured) return configured.replace(/\/$/, '');
  if (typeof window === 'undefined') return '';
  const { protocol, hostname, port, origin } = window.location;
  if (port === '3000')
    return `${protocol}//${hostname}:${process.env.NEXT_PUBLIC_API_PORT || '3001'}`;
  return origin;
}

export const API_BASE = '/api/v1';
