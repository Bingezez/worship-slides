import os from 'node:os';
import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Module,
  NotFoundException,
  Post,
  Query,
} from '@nestjs/common';
import { signToken, verifyToken } from '@ws/config';
import type { LiveDeck, RemoteToken } from '@ws/shared';
import type { AuthContext } from '../../common/context';
import { ENV, PrismaService, type Env } from '../../common/core.module';
import { Auth, Public } from '../../common/decorators';
import { DeckService } from './deck.service';
import { SetlistsModule } from '../setlists/setlists.module';
import { LiveGateway, type RemoteTokenPayload } from './live.gateway';
import { LiveService } from './live.service';
import { BibleModule } from '../bible/bible.module';

const REMOTE_TTL_SECONDS = 12 * 3600;

/** Токен друку: видає worker (спільний AUTH_SECRET), перевіряє API. */
export type PrintTokenPayload = { t: 'print'; teamId: string; setlistId?: string; songId?: string };

/** IPv4-адреси цього комп'ютера в локальній мережі. */
function lanHosts(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i): i is os.NetworkInterfaceInfo => Boolean(i) && i!.family === 'IPv4' && !i!.internal)
    .map((i) => i.address);
}

@Controller()
export class LiveController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly decks: DeckService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Одноразовий токен для пульта з телефона (QR-код), чинний 12 годин. */
  @Post('live/remote-token')
  @HttpCode(200)
  async remoteToken(@Auth() auth: AuthContext): Promise<RemoteToken> {
    const team = await this.prisma.team.findUniqueOrThrow({ where: { id: auth.teamId } });
    const token = signToken<RemoteTokenPayload>(
      this.env.AUTH_SECRET,
      { t: 'remote', teamId: team.id, roomCode: team.roomCode },
      REMOTE_TTL_SECONDS,
    );
    return {
      token,
      roomCode: team.roomCode,
      expiresAt: new Date(Date.now() + REMOTE_TTL_SECONDS * 1000).toISOString(),
      lanHosts: lanHosts(),
    };
  }

  /** Дека для сторінки друку (/print) та експорту PPTX — за підписаним токеном. */
  @Public()
  @Get('print/deck')
  async printDeck(@Query('token') token?: string): Promise<LiveDeck> {
    const payload = verifyToken<PrintTokenPayload>(this.env.AUTH_SECRET, token);
    if (!payload || payload.t !== 'print') throw new NotFoundException();
    const deck = payload.setlistId
      ? await this.decks.forSetlist(payload.teamId, payload.setlistId)
      : payload.songId
        ? await this.decks.forSong(payload.teamId, payload.songId)
        : null;
    if (!deck) throw new NotFoundException();
    return deck;
  }
}

@Module({
  imports: [BibleModule, SetlistsModule],
  controllers: [LiveController],
  providers: [DeckService, LiveService, LiveGateway],
})
export class LiveModule {}
