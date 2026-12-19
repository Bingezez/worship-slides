import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { generateRoomCode, hashPassword, Prisma, verifyPassword } from '@ws/db';
import {
  DEFAULT_THEME,
  type Login,
  type Me,
  type Member,
  type MemberCreate,
  type Register,
  type Role,
  type Team,
  type TeamUpdate,
} from '@ws/shared';
import type { AuthContext } from '../../common/context';
import { ENV, isAiConfigured, PrismaService, TeamEvents, type Env } from '../../common/core.module';
import { toTeamDto } from '../../common/mappers';
import { sanitizeIntro } from '../setlists/setlists.module';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TeamEvents,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Реєстрація створює користувача-адміністратора, команду і стандартну тему. */
  async register(input: Register): Promise<{ userId: string; teamId: string }> {
    if (await this.prisma.user.findUnique({ where: { email: input.email } })) {
      throw new ConflictException('Користувач з такою поштою вже існує');
    }
    const passwordHash = await hashPassword(input.password);
    const roomCode = await this.freeRoomCode();

    return this.prisma.$transaction(async (tx) => {
      const team = await tx.team.create({ data: { name: input.teamName, roomCode } });
      const theme = await tx.theme.create({ data: { teamId: team.id, name: DEFAULT_THEME.name } });
      await tx.team.update({ where: { id: team.id }, data: { defaultThemeId: theme.id } });
      const user = await tx.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash,
          memberships: { create: { teamId: team.id, role: 'ADMIN' } },
        },
      });
      return { userId: user.id, teamId: team.id };
    });
  }

  private dummy: Promise<string> | undefined;
  private dummyHash(): Promise<string> {
    return (this.dummy ??= hashPassword(randomBytes(16).toString('hex')));
  }

  async login(input: Login): Promise<{ userId: string; teamId: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      include: { memberships: true },
    });
    // Для неіснуючої пошти теж рахуємо хеш: час відповіді не видає, чи є такий користувач.
    const ok = await verifyPassword(input.password, user?.passwordHash ?? (await this.dummyHash()));
    const membership = user?.memberships[0];
    if (!user || !ok || !membership) throw new UnauthorizedException('Невірна пошта або пароль');
    return { userId: user.id, teamId: membership.teamId };
  }

  async me(auth: AuthContext): Promise<Me> {
    const [user, team] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } }),
      this.team(auth.teamId),
    ]);
    return {
      user: { id: user.id, email: user.email, name: user.name },
      team,
      role: auth.role,
      aiEnabled: isAiConfigured(this.env),
    };
  }

  async team(teamId: string): Promise<Team> {
    const team = await this.prisma.team.findUniqueOrThrow({
      where: { id: teamId },
      include: { logoMedia: true },
    });
    const media = await this.prisma.media.findMany({
      where: { teamId, id: { in: team.startSlideMediaIds } },
    });
    return toTeamDto(team, media);
  }

  /**
   * Оформлення показу (логотип, стартовий слайд, рядок CCLI) може змінювати й редактор;
   * назву команди та тему за замовчуванням — лише адміністратор.
   */
  async updateTeam(teamId: string, input: TeamUpdate, role: Role): Promise<Team> {
    if (role !== 'ADMIN' && (input.name !== undefined || input.defaultThemeId !== undefined)) {
      throw new ForbiddenException('Назву команди й тему за замовчуванням змінює адміністратор');
    }
    if (input.defaultThemeId) {
      const theme = await this.prisma.theme.findFirst({
        where: { id: input.defaultThemeId, teamId },
      });
      if (!theme) throw new BadRequestException('Тему не знайдено');
    }
    if (input.logoMediaId) {
      const media = await this.prisma.media.findFirst({
        where: { id: input.logoMediaId, teamId, type: 'IMAGE' },
      });
      if (!media) throw new BadRequestException('Зображення логотипа не знайдено');
    }
    if (input.startSlideMediaIds) {
      const ids = [...new Set(input.startSlideMediaIds)];
      const count = await this.prisma.media.count({
        where: { teamId, id: { in: ids }, type: 'IMAGE' },
      });
      if (count !== ids.length)
        throw new BadRequestException('Зображення для стартових слайдів не знайдено');
      input = { ...input, startSlideMediaIds: ids };
    }
    const { intro, ...rest } = input;
    await this.prisma.team.update({
      where: { id: teamId },
      data: {
        ...rest,
        ...(intro === undefined
          ? {}
          : {
              intro:
                intro === null ? Prisma.DbNull : await sanitizeIntro(this.prisma, teamId, intro),
            }),
      },
    });
    this.events.contentChanged(teamId);
    return this.team(teamId);
  }

  async regenerateRoomCode(teamId: string): Promise<Team> {
    await this.prisma.team.update({
      where: { id: teamId },
      data: { roomCode: await this.freeRoomCode() },
    });
    return this.team(teamId);
  }

  async members(teamId: string): Promise<Member[]> {
    const rows = await this.prisma.membership.findMany({
      where: { teamId },
      include: { user: true },
      orderBy: { user: { createdAt: 'asc' } },
    });
    return rows.map((m) => ({
      userId: m.userId,
      email: m.user.email,
      name: m.user.name,
      role: m.role as Role,
    }));
  }

  async addMember(teamId: string, input: MemberCreate): Promise<Member[]> {
    if (await this.prisma.user.findUnique({ where: { email: input.email } })) {
      throw new ConflictException('Користувач з такою поштою вже існує');
    }
    await this.prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        passwordHash: await hashPassword(input.password),
        memberships: { create: { teamId, role: input.role } },
      },
    });
    return this.members(teamId);
  }

  async updateMember(auth: AuthContext, userId: string, role: Role): Promise<Member[]> {
    const membership = await this.membership(auth.teamId, userId);
    if (membership.role === 'ADMIN' && role !== 'ADMIN') await this.assertNotLastAdmin(auth.teamId);
    await this.prisma.membership.update({
      where: { userId_teamId: { userId, teamId: auth.teamId } },
      data: { role },
    });
    return this.members(auth.teamId);
  }

  async removeMember(auth: AuthContext, userId: string): Promise<Member[]> {
    if (userId === auth.userId) throw new ForbiddenException('Не можна видалити себе');
    const membership = await this.membership(auth.teamId, userId);
    if (membership.role === 'ADMIN') await this.assertNotLastAdmin(auth.teamId);
    await this.prisma.membership.delete({
      where: { userId_teamId: { userId, teamId: auth.teamId } },
    });
    const left = await this.prisma.membership.count({ where: { userId } });
    if (left === 0) await this.prisma.user.delete({ where: { id: userId } });
    return this.members(auth.teamId);
  }

  private async membership(teamId: string, userId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_teamId: { userId, teamId } },
    });
    if (!membership) throw new NotFoundException('Учасника не знайдено');
    return membership;
  }

  private async assertNotLastAdmin(teamId: string): Promise<void> {
    const admins = await this.prisma.membership.count({ where: { teamId, role: 'ADMIN' } });
    if (admins <= 1)
      throw new ForbiddenException('У команді має лишитися хоча б один адміністратор');
  }

  private async freeRoomCode(): Promise<string> {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      if (!(await this.prisma.team.findUnique({ where: { roomCode: code } }))) return code;
    }
    throw new Error('Не вдалося згенерувати код кімнати');
  }
}
