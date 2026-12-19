import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { normalizeSearchText, Prisma } from '@ws/db';
import {
  DEFAULT_THEME,
  type Resplit,
  type SectionInput,
  type Song,
  type SongCreate,
  type SongList,
  type SongUpdate,
} from '@ws/shared';
import { buildDeck, splitSection, type SplitOptions } from '@ws/slide-engine';
import { PrismaService, TeamEvents } from '../../common/core.module';
import { asSlides, toSongDto } from '../../common/mappers';

const PAGE_SIZE = 30;

@Injectable()
export class SongsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TeamEvents,
  ) {}

  /** Пошук за назвою і текстом (триграмний індекс по searchText). */
  async list(
    teamId: string,
    query: { q?: string; tag?: string; page?: number },
  ): Promise<SongList> {
    const page = Math.max(1, query.page ?? 1);
    const q = normalizeSearchText(query.q);
    const where: Prisma.SongWhereInput = {
      teamId,
      ...(q ? { searchText: { contains: q } } : {}),
      ...(query.tag ? { tags: { has: query.tag } } : {}),
    };

    const [rows, total, tagRows] = await Promise.all([
      this.prisma.song.findMany({
        where,
        include: { sections: true },
        orderBy: q ? { title: 'asc' } : { updatedAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.song.count({ where }),
      this.prisma.$queryRaw<Array<{ tag: string }>>`
        SELECT DISTINCT unnest("tags") AS tag FROM "Song" WHERE "teamId" = ${teamId} ORDER BY 1`,
    ]);

    return {
      items: rows.map((song) => {
        const deck = buildDeck({
          order: song.order,
          sections: song.sections.map((s) => ({ ...s, slides: asSlides(s.slides) })),
        });
        return {
          id: song.id,
          title: song.title,
          author: song.author,
          key: song.key,
          tags: song.tags,
          firstLine: deck[0]?.lines[0] ?? null,
          slideCount: deck.length,
          updatedAt: song.updatedAt.toISOString(),
        };
      }),
      total,
      page,
      pageSize: PAGE_SIZE,
      tags: tagRows.map((r) => r.tag),
    };
  }

  async get(teamId: string, id: string): Promise<Song> {
    const song = await this.prisma.song.findFirst({
      where: { id, teamId },
      include: { sections: true },
    });
    if (!song) throw new NotFoundException('Пісню не знайдено');
    return toSongDto(song);
  }

  async create(teamId: string, input: SongCreate): Promise<Song> {
    await this.assertTheme(teamId, input.themeId);
    const split = await this.splitOptions(teamId, input.themeId ?? null);
    const sections = this.prepareSections(input.sections, split);
    const order = input.order?.length ? input.order : sections.map((s) => s.code);

    const song = await this.prisma.song.create({
      data: {
        teamId,
        title: input.title,
        author: input.author ?? null,
        key: input.key ?? null,
        tempo: input.tempo ?? null,
        videoUrl: input.videoUrl ?? null,
        language: input.language ?? 'uk',
        sourceUrl: input.sourceUrl ?? null,
        ccliNumber: input.ccliNumber ?? null,
        themeId: input.themeId ?? null,
        tags: input.tags ?? [],
        chords: input.chords ?? undefined,
        order,
        searchText: searchTextOf(input.title, input.author, sections),
        sections: { create: sections },
      },
      include: { sections: true },
    });
    return toSongDto(song);
  }

  async update(teamId: string, id: string, input: SongUpdate): Promise<Song> {
    const current = await this.get(teamId, id);
    if (input.themeId !== undefined) await this.assertTheme(teamId, input.themeId);

    const themeId = input.themeId !== undefined ? input.themeId : current.themeId;
    const sections = input.sections
      ? this.prepareSections(input.sections, await this.splitOptions(teamId, themeId))
      : null;

    const codes = new Set((sections ?? current.sections).map((s) => s.code));
    const order = (input.order ?? current.order).filter((code) => codes.has(code));
    if (input.order && order.length !== input.order.length) {
      throw new BadRequestException('У порядку є невідома секція');
    }

    const title = input.title ?? current.title;
    const author = input.author !== undefined ? input.author : current.author;

    const song = await this.prisma.$transaction(async (tx) => {
      if (sections) await tx.section.deleteMany({ where: { songId: id } });
      return tx.song.update({
        where: { id },
        data: {
          title,
          author,
          key: input.key,
          tempo: input.tempo,
          videoUrl: input.videoUrl,
          language: input.language,
          sourceUrl: input.sourceUrl,
          ccliNumber: input.ccliNumber,
          themeId: input.themeId,
          tags: input.tags,
          chords: input.chords === undefined ? undefined : (input.chords ?? Prisma.DbNull),
          order,
          searchText: searchTextOf(title, author, sections ?? current.sections),
          ...(sections ? { sections: { create: sections } } : {}),
        },
        include: { sections: true },
      });
    });
    this.events.contentChanged(teamId);
    return toSongDto(song);
  }

  async remove(teamId: string, id: string): Promise<void> {
    await this.get(teamId, id);
    await this.prisma.song.delete({ where: { id } });
    this.events.contentChanged(teamId);
  }

  /** Перерахувати слайди всіх секцій з новими maxLines / maxChars. */
  async resplit(teamId: string, id: string, opts: Resplit): Promise<Song> {
    const song = await this.get(teamId, id);
    await this.prisma.$transaction(
      song.sections.map((section) =>
        this.prisma.section.update({
          where: { id: section.id },
          data: { slides: splitSection(section.lines, opts) },
        }),
      ),
    );
    this.events.contentChanged(teamId);
    return this.get(teamId, id);
  }

  private prepareSections(input: SectionInput[], split: SplitOptions) {
    return input.map((section, position) => {
      // Порожній рядок усередині секції — межа строфи (розрив слайда); зайві прибираємо.
      const lines = section.lines
        .map((l) => l.trim())
        .filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== ''))
        .filter((l, i, all) => l !== '' || (i > 0 && i < all.length - 1));
      const given = (section.slides ?? [])
        .map((slide) => slide.map((l) => l.trim()).filter(Boolean))
        .filter((slide) => slide.length > 0);
      return {
        code: section.code,
        type: section.type,
        label: section.label,
        // Вихідні рядки зберігаємо, доки розбиття містить ті самі слова
        // (тоді довгий рядок можна знову зібрати під час resplit); інакше беремо рядки зі слайдів.
        lines: given.length > 0 && words(given.flat()) !== words(lines) ? given.flat() : lines,
        slides: given.length > 0 ? given : splitSection(lines, split),
        position,
      };
    });
  }

  /** maxLines / maxChars теми пісні, а якщо її немає — теми команди. */
  private async splitOptions(teamId: string, themeId: string | null): Promise<SplitOptions> {
    const team = await this.prisma.team.findUnique({ where: { id: teamId } });
    const id = themeId ?? team?.defaultThemeId;
    const theme = id ? await this.prisma.theme.findFirst({ where: { id, teamId } }) : null;
    return {
      maxLines: theme?.maxLines ?? DEFAULT_THEME.maxLines,
      maxChars: theme?.maxChars ?? DEFAULT_THEME.maxChars,
    };
  }

  private async assertTheme(teamId: string, themeId: string | null | undefined): Promise<void> {
    if (!themeId) return;
    const theme = await this.prisma.theme.findFirst({ where: { id: themeId, teamId } });
    if (!theme) throw new BadRequestException('Тему не знайдено');
  }
}

const words = (lines: string[]) => lines.join(' ').replace(/\s+/g, ' ').trim();

function searchTextOf(
  title: string,
  author: string | null | undefined,
  sections: Array<{ lines: string[] }>,
): string {
  return normalizeSearchText(title, author, ...sections.flatMap((s) => s.lines));
}
