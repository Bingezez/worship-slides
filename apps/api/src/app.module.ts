import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth.guard';
import { CoreModule, PrismaService, RedisService } from './common/core.module';
import { Public } from './common/decorators';
import { AuthModule } from './modules/auth/auth.module';
import { ExportModule } from './modules/export/export.module';
import { ImportModule } from './modules/import/import.module';
import { LiveModule } from './modules/live/live.module';
import { MediaModule } from './modules/media/media.module';
import { BibleModule } from './modules/bible/bible.module';
import { ProfilesModule } from './modules/profiles/profiles.module';
import { SetlistsModule } from './modules/setlists/setlists.module';
import { SongsModule } from './modules/songs/songs.module';
import { TelegramModule } from './modules/telegram/telegram.module';
import { ThemesModule } from './modules/themes/themes.module';

@Controller()
class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get('health')
  async health(): Promise<{ ok: true }> {
    await Promise.all([this.prisma.$queryRaw`SELECT 1`, this.redis.client.ping()]);
    return { ok: true };
  }
}

@Module({
  imports: [
    CoreModule,
    AuthModule,
    SongsModule,
    ImportModule,
    SetlistsModule,
    TelegramModule,
    ThemesModule,
    MediaModule,
    ExportModule,
    LiveModule,
    BibleModule,
    ProfilesModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
