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
import {
  DEFAULT_THEME,
  ThemeCreateZ,
  ThemeUpdateZ,
  type Theme,
  type ThemeCreate,
  type ThemeUpdate,
} from '@ws/shared';
import type { AuthContext } from '../../common/context';
import { PrismaService, TeamEvents } from '../../common/core.module';
import { Auth, EDITORS, Roles } from '../../common/decorators';
import { toThemeDto } from '../../common/mappers';
import { ZodPipe } from '../../common/zod.pipe';

@Injectable()
export class ThemesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TeamEvents,
  ) {}

  async list(teamId: string): Promise<Theme[]> {
    const themes = await this.prisma.theme.findMany({
      where: { teamId },
      include: { bgMedia: true },
      orderBy: { createdAt: 'asc' },
    });
    return themes.map(toThemeDto);
  }

  async get(teamId: string, id: string): Promise<Theme> {
    const theme = await this.prisma.theme.findFirst({
      where: { id, teamId },
      include: { bgMedia: true },
    });
    if (!theme) throw new NotFoundException('Тему не знайдено');
    return toThemeDto(theme);
  }

  async create(teamId: string, input: ThemeCreate): Promise<Theme> {
    await this.assertMedia(teamId, input.bgMediaId);
    const theme = await this.prisma.theme.create({
      data: { ...DEFAULT_THEME, ...input, teamId },
      include: { bgMedia: true },
    });
    // Перша тема команди стає темою за замовчуванням.
    await this.prisma.team.updateMany({
      where: { id: teamId, defaultThemeId: null },
      data: { defaultThemeId: theme.id },
    });
    this.events.contentChanged(teamId);
    return toThemeDto(theme);
  }

  async update(teamId: string, id: string, input: ThemeUpdate): Promise<Theme> {
    await this.get(teamId, id);
    await this.assertMedia(teamId, input.bgMediaId);
    const theme = await this.prisma.theme.update({
      where: { id },
      data: input,
      include: { bgMedia: true },
    });
    this.events.contentChanged(teamId);
    return toThemeDto(theme);
  }

  async remove(teamId: string, id: string): Promise<void> {
    await this.get(teamId, id);
    await this.prisma.theme.delete({ where: { id } });
    this.events.contentChanged(teamId);
  }

  private async assertMedia(teamId: string, mediaId: string | null | undefined): Promise<void> {
    if (!mediaId) return;
    const media = await this.prisma.media.findFirst({ where: { id: mediaId, teamId } });
    if (!media) throw new BadRequestException('Фон не знайдено');
  }
}

@Controller('themes')
export class ThemesController {
  constructor(private readonly themes: ThemesService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<Theme[]> {
    return this.themes.list(auth.teamId);
  }

  @Get(':id')
  get(@Auth() auth: AuthContext, @Param('id') id: string): Promise<Theme> {
    return this.themes.get(auth.teamId, id);
  }

  @Roles(...EDITORS)
  @Post()
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ThemeCreateZ)) body: ThemeCreate,
  ): Promise<Theme> {
    return this.themes.create(auth.teamId, body);
  }

  @Roles(...EDITORS)
  @Patch(':id')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(ThemeUpdateZ)) body: ThemeUpdate,
  ): Promise<Theme> {
    return this.themes.update(auth.teamId, id, body);
  }

  @Roles(...EDITORS)
  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.themes.remove(auth.teamId, id);
  }
}

@Module({ controllers: [ThemesController], providers: [ThemesService] })
export class ThemesModule {}
