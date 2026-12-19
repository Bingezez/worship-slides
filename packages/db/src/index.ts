import { randomInt } from 'node:crypto';
import { PrismaClient } from '../generated/client';

export { Prisma, PrismaClient } from '../generated/client';
export { ItemType, MediaType, Role, SectionType } from '../generated/client';
export type {
  ExportJob,
  ImportJob,
  Media,
  Membership,
  Section,
  Session,
  Setlist,
  SetlistItem,
  Song,
  Team,
  Theme,
  User,
} from '../generated/client';

let client: PrismaClient | undefined;

/** Єдиний екземпляр PrismaClient на процес. */
export function getPrisma(): PrismaClient {
  client ??= new PrismaClient();
  return client;
}

/** Нормалізація тексту для пошуку: нижній регістр, без розділових знаків і зайвих пробілів. */
export function normalizeSearchText(...parts: Array<string | null | undefined>): string {
  return parts
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/[ʼ’'`]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без схожих 0/O, 1/I

/** Короткий код кімнати, напр. "K7XQ2M". */
export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)];
  }
  return code;
}

export { hashPassword, verifyPassword } from './password';
