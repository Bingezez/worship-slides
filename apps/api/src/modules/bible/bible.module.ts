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
  Post,
  Query,
} from '@nestjs/common';
import {
  BIBLE_BOOKS,
  BIBLE_CATALOG,
  BibleInstallZ,
  BibleSearchZ,
  formatReference,
  JobIdZ,
  parseReference,
  type BiblePassageResponse,
  type BibleTranslation,
  type BibleVerse,
  type Passage,
} from '@ws/shared';
import type { z } from 'zod';
import type { AuthContext } from '../../common/context';
import { PrismaService, QueueService } from '../../common/core.module';
import { Auth, EDITORS, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';

type JobId = z.infer<typeof JobIdZ>;

/** Межа довжини уривка на один елемент сетліста. */
const MAX_VERSES = 200;

@Injectable()
export class BibleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
  ) {}

  /** Каталог перекладів: встановлені (з кількістю віршів) і доступні для встановлення. */
  async translations(teamId: string): Promise<BibleTranslation[]> {
    const [installed, pending] = await Promise.all([
      this.prisma.bibleTranslation.findMany(),
      this.prisma.importJob.findMany({
        where: { teamId, kind: 'bible', status: { notIn: ['done', 'failed'] } },
        select: { id: true, input: true },
      }),
    ]);
    const installing = new Map(
      pending.map((j) => [(j.input as { translation?: string }).translation ?? '', j.id]),
    );
    const known = new Map(BIBLE_CATALOG.map((t) => [t.id, t]));
    for (const t of installed) known.set(t.id, { id: t.id, name: t.name, language: t.language });
    return [...known.values()].map((t) => {
      const row = installed.find((i) => i.id === t.id);
      return {
        ...t,
        verses: row?.verses ?? 0,
        installed: Boolean(row && row.verses > 0),
        installing: installing.get(t.id) ?? null,
      };
    });
  }

  async install(teamId: string, id: string): Promise<JobId> {
    if (!BIBLE_CATALOG.some((t) => t.id === id))
      throw new BadRequestException('Невідомий переклад');
    const running = await this.prisma.importJob.findFirst({
      where: { kind: 'bible', status: { notIn: ['done', 'failed'] } },
    });
    if (running && (running.input as { translation?: string }).translation === id) {
      return { jobId: running.id };
    }
    const job = await this.prisma.importJob.create({
      data: { teamId, kind: 'bible', status: 'queued', input: { translation: id } },
    });
    await this.queues.bibleInstall.add('bible-install', { importJobId: job.id });
    return { jobId: job.id };
  }

  async remove(id: string): Promise<void> {
    await this.prisma.bibleTranslation.deleteMany({ where: { id } });
  }

  /** Вірші за посиланням («Ів 3:16-18; Пс 22»). */
  async passage(translation: string, reference: string): Promise<BiblePassageResponse> {
    const installed = await this.prisma.bibleTranslation.findUnique({ where: { id: translation } });
    if (!installed || installed.verses === 0) {
      throw new NotFoundException(
        'Переклад не встановлено — додайте його в Налаштуваннях → Біблія',
      );
    }
    const parsed = parseReference(reference);
    if (parsed.error) throw new BadRequestException(parsed.error);
    const verses = await this.versesFor(translation, parsed.passages);
    if (verses.length === 0) throw new NotFoundException('Таких віршів у цьому перекладі немає');
    return {
      translation,
      reference: formatReference(parsed.passages),
      passages: parsed.passages,
      verses,
    };
  }

  async versesFor(translation: string, passages: Passage[]): Promise<BibleVerse[]> {
    const out: BibleVerse[] = [];
    for (const p of passages) {
      const rows = await this.prisma.bibleVerse.findMany({
        where: {
          translation,
          book: p.book,
          chapter: p.chapter,
          ...(p.from !== null ? { verse: { gte: p.from, lte: p.to ?? p.from } } : {}),
        },
        orderBy: { verse: 'asc' },
        take: MAX_VERSES,
        select: { book: true, chapter: true, verse: true, text: true },
      });
      out.push(...rows);
      if (out.length >= MAX_VERSES) break;
    }
    return out.slice(0, MAX_VERSES);
  }

  /** Пошук за словами в тексті перекладу (для «знайти вірш»). */
  async search(translation: string, q: string): Promise<BibleVerse[]> {
    return this.prisma.bibleVerse.findMany({
      where: { translation, text: { contains: q, mode: 'insensitive' } },
      orderBy: [{ book: 'asc' }, { chapter: 'asc' }, { verse: 'asc' }],
      take: 50,
      select: { book: true, chapter: true, verse: true, text: true },
    });
  }
}

@Controller('bible')
export class BibleController {
  constructor(private readonly bible: BibleService) {}

  @Get('translations')
  translations(@Auth() auth: AuthContext): Promise<BibleTranslation[]> {
    return this.bible.translations(auth.teamId);
  }

  @Roles(...EDITORS)
  @Post('translations/install')
  @HttpCode(200)
  install(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(BibleInstallZ)) body: { id: string },
  ): Promise<JobId> {
    return this.bible.install(auth.teamId, body.id);
  }

  @Roles('ADMIN')
  @Delete('translations/:id')
  @HttpCode(204)
  remove(@Param('id') id: string): Promise<void> {
    return this.bible.remove(id);
  }

  @Get('books')
  books() {
    return BIBLE_BOOKS.map(({ id, name, short, chapters }) => ({ id, name, short, chapters }));
  }

  @Get('passage')
  passage(
    @Query('translation') translation = '',
    @Query('ref') ref = '',
  ): Promise<BiblePassageResponse> {
    if (!translation) throw new BadRequestException('Не вибрано переклад');
    return this.bible.passage(translation, ref);
  }

  @Get('search')
  search(@Query() query: unknown): Promise<BibleVerse[]> {
    const parsed = BibleSearchZ.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Введіть щонайменше 3 літери');
    return this.bible.search(parsed.data.translation, parsed.data.q);
  }
}

@Module({ controllers: [BibleController], providers: [BibleService], exports: [BibleService] })
export class BibleModule {}
