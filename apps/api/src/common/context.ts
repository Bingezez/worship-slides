import type { Role } from '@ws/shared';

export type AuthContext = {
  userId: string;
  teamId: string;
  role: Role;
  sessionId: string;
};

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export const SESSION_COOKIE = 'ws_session';
export const SESSION_TTL_DAYS = 30;

/** Публічна адреса об'єкта сховища (віддається через API, однаково для local і S3). */
export const fileUrl = (key: string): string => `/api/v1/files/${key}`;
export const fileUrlOrNull = (key: string | null | undefined): string | null =>
  key ? fileUrl(key) : null;
