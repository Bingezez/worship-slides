import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { Role } from '@ws/shared';
import type { AuthContext } from './context';

export const IS_PUBLIC = 'isPublic';
/** Маршрут доступний без входу. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = 'roles';
/** Маршрут доступний лише переліченим ролям. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Ролі, що можуть змінювати вміст (пісні, сетлісти, теми, медіа). */
export const EDITORS: Role[] = ['ADMIN', 'EDITOR'];

/** Контекст авторизованого користувача. */
export const Auth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<FastifyRequest>();
  return req.auth!;
});
