import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { Prisma } from '@ws/db';
import {
  ServiceProfileCreateZ,
  ServiceProfileUpdateZ,
  type ServiceProfile,
  type ServiceProfileCreate,
  type ServiceProfileUpdate,
} from '@ws/shared';
import { fileUrl, fileUrlOrNull, type AuthContext } from '../../common/context';
import { PrismaService, TeamEvents } from '../../common/core.module';
import { Auth, EDITORS, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';

type DbProfile = Prisma.ServiceProfileGetPayload<{ include: { logoMedia: true } }>;

export function toProfileDto(p: DbProfile): ServiceProfile {
  return {
    id: p.id,
    name: p.name,
    weekday: p.weekday,
    time: p.time,
    themeId: p.themeId,
    logoMediaId: p.logoMediaId,
    startSlideText: p.startSlideText,
    color: p.color,
    position: p.position,
    logo: p.logoMedia
      ? {
          id: p.logoMedia.id,
          type: p.logoMedia.type,
          url: fileUrl(p.logoMedia.key),
          thumbUrl: fileUrlOrNull(p.logoMedia.thumbKey),
        }
      : null,
  };
}

/** Типи служінь команди: недільне, молодіжне… зі своїми темою, лого та розкладом. */
@Injectable()
export class ProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TeamEvents,
  ) {}

  async list(teamId: string): Promise<ServiceProfile[]> {
    const rows = await this.prisma.serviceProfile.findMany({
      where: { teamId },
      include: { logoMedia: true },
      orderBy: { position: 'asc' },
    });
    return rows.map(toProfileDto);
  }

  async create(teamId: string, input: ServiceProfileCreate): Promise<ServiceProfile> {
    await this.assertRefs(teamId, input);
    const count = await this.prisma.serviceProfile.count({ where: { teamId } });
    const row = await this.prisma.serviceProfile.create({
      data: {
        teamId,
        name: input.name,
        weekday: input.weekday ?? null,
        time: input.time ?? null,
        themeId: input.themeId ?? null,
        logoMediaId: input.logoMediaId ?? null,
        startSlideText: input.startSlideText || null,
        color: input.color ?? '#F5B83D',
        position: count,
      },
      include: { logoMedia: true },
    });
    return toProfileDto(row);
  }

  async update(teamId: string, id: string, input: ServiceProfileUpdate): Promise<ServiceProfile> {
    await this.get(teamId, id);
    await this.assertRefs(teamId, input);
    const row = await this.prisma.serviceProfile.update({
      where: { id },
      data: {
        ...input,
        startSlideText:
          input.startSlideText === undefined ? undefined : input.startSlideText || null,
      },
      include: { logoMedia: true },
    });
    this.events.contentChanged(teamId);
    return toProfileDto(row);
  }

  async remove(teamId: string, id: string): Promise<void> {
    await this.get(teamId, id);
    await this.prisma.serviceProfile.delete({ where: { id } });
    this.events.contentChanged(teamId);
  }

  private async get(teamId: string, id: string) {
    const row = await this.prisma.serviceProfile.findFirst({ where: { id, teamId } });
    if (!row) throw new NotFoundException('Тип служіння не знайдено');
    return row;
  }

  private async assertRefs(teamId: string, input: ServiceProfileUpdate): Promise<void> {
    if (input.themeId) {
      const theme = await this.prisma.theme.count({ where: { id: input.themeId, teamId } });
      if (!theme) throw new BadRequestException('Тему не знайдено');
    }
    if (input.logoMediaId) {
      const media = await this.prisma.media.count({
        where: { id: input.logoMediaId, teamId, type: 'IMAGE' },
      });
      if (!media) throw new BadRequestException('Логотип не знайдено');
    }
  }
}

@Controller('profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<ServiceProfile[]> {
    return this.profiles.list(auth.teamId);
  }

  @Roles(...EDITORS)
  @Post()
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ServiceProfileCreateZ)) body: ServiceProfileCreate,
  ): Promise<ServiceProfile> {
    return this.profiles.create(auth.teamId, body);
  }

  @Roles(...EDITORS)
  @Patch(':id')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(ServiceProfileUpdateZ)) body: ServiceProfileUpdate,
  ): Promise<ServiceProfile> {
    return this.profiles.update(auth.teamId, id, body);
  }

  @Roles(...EDITORS)
  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.profiles.remove(auth.teamId, id);
  }
}

@Module({ controllers: [ProfilesController], providers: [ProfilesService] })
export class ProfilesModule {}
