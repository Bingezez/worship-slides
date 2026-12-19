import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Role } from '@ws/shared';
import { PrismaService } from '../../common/core.module';
import { SESSION_TTL_DAYS, type AuthContext } from '../../common/context';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Сесії в БД: у cookie лежить випадковий токен, у таблиці — його sha256. */
@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, teamId: string): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 3600 * 1000);
    await this.prisma.session.create({
      data: { tokenHash: hashToken(token), userId, teamId, expiresAt },
    });
    return { token, expiresAt };
  }

  /** Повертає контекст користувача або null, якщо сесія недійсна. */
  async resolve(token: string | undefined | null): Promise<AuthContext | null> {
    if (!token) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!session || session.expiresAt < new Date()) return null;
    const membership = await this.prisma.membership.findUnique({
      where: { userId_teamId: { userId: session.userId, teamId: session.teamId } },
    });
    if (!membership) return null;
    return {
      userId: session.userId,
      teamId: session.teamId,
      role: membership.role as Role,
      sessionId: session.id,
    };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }
}
