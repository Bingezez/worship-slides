import { randomBytes } from 'node:crypto';
import { BadRequestException, Controller, HttpCode, Inject, Module, Post } from '@nestjs/common';
import { telegramLinkKey, type TelegramLink } from '@ws/shared';
import type { AuthContext } from '../../common/context';
import { ENV, RedisService, type Env } from '../../common/core.module';
import { Auth, EDITORS, Roles } from '../../common/decorators';

const TTL_SECONDS = 15 * 60;

@Controller('telegram')
export class TelegramController {
  constructor(
    private readonly redis: RedisService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Одноразовий код, яким чат Telegram прив'язується до команди. */
  @Roles(...EDITORS)
  @Post('link')
  @HttpCode(200)
  async link(@Auth() auth: AuthContext): Promise<TelegramLink> {
    if (!this.env.TELEGRAM_BOT_TOKEN)
      throw new BadRequestException(
        'Бота ще не налаштовано: створіть його в @BotFather і впишіть TELEGRAM_BOT_TOKEN у файл .env.',
      );
    const code = randomBytes(8).toString('hex');
    await this.redis.client.set(telegramLinkKey(code), auth.teamId, 'EX', TTL_SECONDS);
    return { code };
  }
}

@Module({ controllers: [TelegramController] })
export class TelegramModule {}
