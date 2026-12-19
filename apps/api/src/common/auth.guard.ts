import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import type { Role } from '@ws/shared';
import { SessionsService } from '../modules/auth/sessions.service';
import { SESSION_COOKIE } from './context';
import { IS_PUBLIC, ROLES } from './decorators';

/** Глобальний guard: сесія з cookie + перевірка ролі (розділ 13.1). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);

    const req = ctx
      .switchToHttp()
      .getRequest<FastifyRequest & { cookies?: Record<string, string> }>();
    const auth = await this.sessions.resolve(req.cookies?.[SESSION_COOKIE]);
    if (auth) req.auth = auth;

    if (isPublic) return true;
    if (!auth) throw new UnauthorizedException('Потрібно увійти');

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (roles && !roles.includes(auth.role)) {
      throw new ForbiddenException('Недостатньо прав для цієї дії');
    }
    return true;
  }
}
