import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  LoginZ,
  MemberCreateZ,
  MemberUpdateZ,
  RegisterZ,
  TeamUpdateZ,
  type Login,
  type Me,
  type Member,
  type MemberCreate,
  type MemberUpdate,
  type Register,
  type Team,
  type TeamUpdate,
} from '@ws/shared';
import { SESSION_COOKIE, type AuthContext } from '../../common/context';
import { ENV, RedisService, type Env } from '../../common/core.module';
import { Auth, EDITORS, Public, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';
import { AuthService } from './auth.service';
import { SessionsService } from './sessions.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly redis: RedisService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Не більше 10 спроб входу на одну пошту і 100 з однієї адреси за 15 хвилин. */
  private async limitLogin(email: string, req: FastifyRequest): Promise<string> {
    const ip = String(req.headers['x-real-ip'] ?? req.ip);
    const emailKey = `rl:login:e:${createHash('sha256').update(email.toLowerCase()).digest('hex')}`;
    for (const [key, max] of [
      [emailKey, 10],
      [`rl:login:ip:${ip}`, 100],
    ] as const) {
      const count = await this.redis.client.incr(key);
      if (count === 1) await this.redis.client.expire(key, 900);
      if (count > max)
        throw new HttpException(
          'Забагато спроб входу. Спробуйте за 15 хвилин.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
    }
    return emailKey;
  }

  @Public()
  @Post('register')
  async register(
    @Body(new ZodPipe(RegisterZ)) body: Register,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Me> {
    if (!this.env.ALLOW_REGISTRATION)
      throw new ForbiddenException(
        'Реєстрацію на цьому сервері вимкнено. Попросіть адміністратора додати вас у команду.',
      );
    const { userId, teamId } = await this.auth.register(body);
    return this.startSession(reply, userId, teamId);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginZ)) body: Login,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Me> {
    const emailKey = await this.limitLogin(body.email, req);
    const { userId, teamId } = await this.auth.login(body);
    await this.redis.client.del(emailKey); // успішний вхід скидає лічильник пошти
    return this.startSession(reply, userId, teamId);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Auth() auth: AuthContext,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.sessions.revoke(auth.sessionId);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  @Get('me')
  me(@Auth() auth: AuthContext): Promise<Me> {
    return this.auth.me(auth);
  }

  private async startSession(reply: FastifyReply, userId: string, teamId: string): Promise<Me> {
    const { token, expiresAt } = await this.sessions.create(userId, teamId);
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.env.APP_URL.startsWith('https://'),
      path: '/',
      expires: expiresAt,
    });
    const auth = await this.sessions.resolve(token);
    return this.auth.me(auth!);
  }
}

@Controller('team')
export class TeamController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  get(@Auth() auth: AuthContext): Promise<Team> {
    return this.auth.team(auth.teamId);
  }

  @Roles(...EDITORS)
  @Patch()
  update(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(TeamUpdateZ)) body: TeamUpdate,
  ): Promise<Team> {
    return this.auth.updateTeam(auth.teamId, body, auth.role);
  }

  @Roles('ADMIN')
  @Post('room-code')
  @HttpCode(200)
  regenerateRoomCode(@Auth() auth: AuthContext): Promise<Team> {
    return this.auth.regenerateRoomCode(auth.teamId);
  }

  @Roles('ADMIN')
  @Get('members')
  members(@Auth() auth: AuthContext): Promise<Member[]> {
    return this.auth.members(auth.teamId);
  }

  @Roles('ADMIN')
  @Post('members')
  addMember(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(MemberCreateZ)) body: MemberCreate,
  ): Promise<Member[]> {
    return this.auth.addMember(auth.teamId, body);
  }

  @Roles('ADMIN')
  @Patch('members/:userId')
  updateMember(
    @Auth() auth: AuthContext,
    @Param('userId') userId: string,
    @Body(new ZodPipe(MemberUpdateZ)) body: MemberUpdate,
  ): Promise<Member[]> {
    return this.auth.updateMember(auth, userId, body.role);
  }

  @Roles('ADMIN')
  @Delete('members/:userId')
  removeMember(@Auth() auth: AuthContext, @Param('userId') userId: string): Promise<Member[]> {
    return this.auth.removeMember(auth, userId);
  }
}
