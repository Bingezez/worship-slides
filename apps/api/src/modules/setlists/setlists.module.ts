import {
  BadRequestException,
  Body,
  ConflictException,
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
  Put,
} from '@nestjs/common';
import { Prisma } from '@ws/db';
import {
  AudioCueZ,
  PresentationZ,
  SetlistDuplicateZ,
  SetlistIntroZ,
  SetlistMoveZ,
  type SetlistMove,
  StageNotesZ,
  YoutubeRefZ,
  type StageNotes,
  type YoutubeRef,
  type AudioCue,
  type SetlistDuplicate,
  type SetlistIntro,
  SetlistCreateZ,
  SetlistItemsInputZ,
  SetlistUpdateZ,
  type Presentation,
  type Setlist,
  type SetlistCreate,
  type SetlistItemInput,
  type SetlistItemsInput,
  type SetlistSummary,
  type SetlistUpdate,
  parseReference,
  ScriptureZ,
  ThemeOverrideZ,
  type Scripture,
  type ThemeOverride,
} from '@ws/shared';
import { fileUrl, fileUrlOrNull, type AuthContext } from '../../common/context';
import { PrismaService, TeamEvents } from '../../common/core.module';
import { Auth, EDITORS, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';

const WEEK_MS = 7 * 24 * 3600 * 1000;

const itemInclude = {
  song: { include: { sections: { orderBy: { position: 'asc' } } } },
  media: true,
} satisfies Prisma.SetlistItemInclude;

type DbSetlist = Prisma.SetlistGetPayload<{
  include: { items: { include: typeof itemInclude }; profile: true };
}>;

const profileBadge = (p: { id: string; name: string; color: string } | null) =>
  p ? { id: p.id, name: p.name, color: p.color } : null;

export function readScripture(raw: Prisma.JsonValue | null): Scripture | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = ScriptureZ.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Презентація з БД (ключі сховища) або null. */
export function readPresentation(value: Prisma.JsonValue | null): Presentation | null {
  const parsed = PresentationZ.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function readAudio(raw: Prisma.JsonValue | null): AudioCue | null {
  const parsed = AudioCueZ.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function readStage(raw: Prisma.JsonValue | null): StageNotes | null {
  const parsed = StageNotesZ.safeParse(raw);
  return parsed.success && (parsed.data.notes.trim() || parsed.data.mediaId) ? parsed.data : null;
}

export function readYoutube(raw: Prisma.JsonValue | null): YoutubeRef | null {
  const parsed = YoutubeRefZ.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function readIntro(raw: Prisma.JsonValue | null): SetlistIntro | null {
  const parsed = SetlistIntroZ.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function toSetlistDto(setlist: DbSetlist): Setlist {
  return {
    id: setlist.id,
    name: setlist.name,
    date: setlist.date.toISOString(),
    profile: profileBadge(setlist.profile),
    createdAt: setlist.createdAt.toISOString(),
    isTemplate: setlist.isTemplate,
    intro: readIntro(setlist.intro),
    revision: setlist.revision,
    items: [...setlist.items]
      .sort((a, b) => a.position - b.position)
      .map((item) => {
        const presentation = readPresentation(item.presentation);
        return {
          id: item.id,
          position: item.position,
          type: item.type,
          songId: item.songId,
          song: item.song
            ? {
                id: item.song.id,
                title: item.song.title,
                author: item.song.author,
                key: item.song.key,
                hasChords: Boolean(
                  item.song.chords &&
                  typeof item.song.chords === 'object' &&
                  Object.keys(item.song.chords).length,
                ),
                order: item.song.order,
                sections: item.song.sections.map((s) => ({ code: s.code, label: s.label })),
              }
            : null,
          themeId: item.themeId,
          orderOverride: item.orderOverride,
          presentation: presentation
            ? { name: presentation.name, pages: presentation.pages.map(fileUrl) }
            : null,
          media: item.media
            ? {
                id: item.media.id,
                type: item.media.type,
                name: item.media.name,
                url: fileUrl(item.media.key),
                thumbUrl: fileUrlOrNull(item.media.thumbKey),
              }
            : null,
          title: item.title,
          text: item.text,
          countdownTo: item.countdownTo?.toISOString() ?? null,
          style: readStyle(item.style),
          scripture: readScripture(item.scripture),
          audio: readAudio(item.audio),
          duration: item.duration,
          skipped: item.skipped,
          showTitle: item.showTitle,
          stage: readStage(item.stage),
          youtube: readYoutube(item.youtube),
          transpose: item.transpose,
          showChords: item.showChords,
        };
      }),
  };
}

/** Стиль елемента з JSON у БД; невалідний — ігнорується. */
export function readStyle(raw: Prisma.JsonValue | null): ThemeOverride | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = ThemeOverrideZ.safeParse(raw);
  return parsed.success && Object.keys(parsed.data).length > 0 ? parsed.data : null;
}

/** Вступ лише з картинками, логотипами й музикою цієї команди (чуже й видалене відпадає). */
export async function sanitizeIntro(
  prisma: PrismaService,
  teamId: string,
  intro: SetlistIntro,
): Promise<SetlistIntro> {
  const ids = intro.blocks.flatMap((b) =>
    b.type === 'image' ? [b.mediaId] : b.type === 'title' && b.logoMediaId ? [b.logoMediaId] : [],
  );
  const audioId = intro.audio?.mediaId;
  const rows = await prisma.media.findMany({
    where: { teamId, id: { in: [...ids, ...(audioId ? [audioId] : [])] } },
    select: { id: true, type: true },
  });
  const images = new Set(rows.filter((r) => r.type === 'IMAGE').map((r) => r.id));
  const tracks = new Set(rows.filter((r) => r.type === 'AUDIO').map((r) => r.id));
  return {
    blocks: intro.blocks
      .filter((b) => b.type !== 'image' || images.has(b.mediaId))
      .map((b) =>
        b.type === 'title' && b.logoMediaId && !images.has(b.logoMediaId)
          ? { ...b, logoMediaId: null }
          : b,
      ),
    audio:
      intro.audio && (intro.audio.youtubeId || tracks.has(intro.audio.mediaId))
        ? intro.audio
        : null,
  };
}

@Injectable()
export class SetlistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TeamEvents,
  ) {}

  async list(teamId: string): Promise<SetlistSummary[]> {
    const rows = await this.prisma.setlist.findMany({
      where: { teamId },
      include: { _count: { select: { items: true } }, profile: true },
      orderBy: { date: 'desc' },
    });
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      date: s.date.toISOString(),
      itemCount: s._count.items,
      isTemplate: s.isTemplate,
      profile: profileBadge(s.profile),
      createdAt: s.createdAt.toISOString(),
    }));
  }

  async get(teamId: string, id: string): Promise<Setlist> {
    const setlist = await this.prisma.setlist.findFirst({
      where: { id, teamId },
      include: { items: { include: itemInclude }, profile: true },
    });
    if (!setlist) throw new NotFoundException('Сетліст не знайдено');
    return toSetlistDto(setlist);
  }

  async create(teamId: string, input: SetlistCreate): Promise<Setlist> {
    await this.assertProfile(teamId, input.profileId);
    const setlist = await this.prisma.setlist.create({
      data: {
        teamId,
        name: input.name,
        date: parseDate(input.date),
        profileId: input.profileId ?? null,
      },
    });
    return this.get(teamId, setlist.id);
  }

  async update(teamId: string, id: string, input: SetlistUpdate): Promise<Setlist> {
    await this.get(teamId, id);
    await this.assertProfile(teamId, input.profileId);
    await this.prisma.setlist.update({
      where: { id },
      data: {
        name: input.name,
        date: input.date ? parseDate(input.date) : undefined,
        profileId: input.profileId === undefined ? undefined : input.profileId,
        intro:
          input.intro === undefined
            ? undefined
            : input.intro === null
              ? Prisma.DbNull
              : await this.ownIntro(teamId, input.intro),
      },
    });
    this.events.contentChanged(teamId);
    return this.get(teamId, id);
  }

  async remove(teamId: string, id: string): Promise<void> {
    await this.get(teamId, id);
    await this.prisma.setlist.delete({ where: { id } });
    this.events.contentChanged(teamId);
  }

  /** Зберегти порядок і склад: елементи з id оновлюються, без id — створюються, решта видаляються. */
  async saveItems(teamId: string, id: string, input: SetlistItemsInput): Promise<Setlist> {
    const current = await this.prisma.setlist.findFirst({
      where: { id, teamId },
      include: { items: true },
    });
    if (!current) throw new NotFoundException('Сетліст не знайдено');
    if (input.baseRevision !== undefined && input.baseRevision !== current.revision) {
      throw new ConflictException('Програму вже змінили в іншому вікні. Оновіть сторінку.');
    }
    const existing = new Map(current.items.map((i) => [i.id, i]));

    const songIds = [
      ...new Set(input.items.map((i) => i.songId).filter((v): v is string => Boolean(v))),
    ];
    const themeIds = [
      ...new Set(input.items.map((i) => i.themeId).filter((v): v is string => Boolean(v))),
    ];
    const mediaIds = [
      ...new Set(input.items.map((i) => i.mediaId).filter((v): v is string => Boolean(v))),
    ];
    const styleMediaIds = [
      ...new Set(input.items.map((i) => i.style?.bgMediaId).filter((v): v is string => Boolean(v))),
    ];
    const [songs, themes, videos, styleMedia] = await Promise.all([
      this.prisma.song.count({ where: { teamId, id: { in: songIds } } }),
      this.prisma.theme.count({ where: { teamId, id: { in: themeIds } } }),
      this.prisma.media.count({
        where: { teamId, id: { in: mediaIds }, type: { in: ['VIDEO', 'IMAGE'] } },
      }),
      this.prisma.media.count({ where: { teamId, id: { in: styleMediaIds } } }),
    ]);
    if (songs !== songIds.length) throw new BadRequestException('Пісню не знайдено');
    if (themes !== themeIds.length) throw new BadRequestException('Тему не знайдено');
    if (videos !== mediaIds.length) throw new BadRequestException('Файл не знайдено');
    if (styleMedia !== styleMediaIds.length) throw new BadRequestException('Фон не знайдено');

    const tracks = await this.ownAudio(
      teamId,
      input.items.map((i) => i.audio),
    );
    const noteIds = [
      ...new Set(input.items.flatMap((i) => (i.stage?.mediaId ? [i.stage.mediaId] : []))),
    ];
    const noteImages = new Set(
      noteIds.length > 0
        ? (
            await this.prisma.media.findMany({
              where: { teamId, type: 'IMAGE', id: { in: noteIds } },
              select: { id: true },
            })
          ).map((r) => r.id)
        : [],
    );
    const usedIds = new Set<string>();
    const rows: Prisma.SetlistItemUncheckedCreateInput[] = [];
    for (const [position, item] of input.items.entries()) {
      // Невідомий id — елемент повернули через «Скасувати» після видалення: створюємо заново.
      const previous = item.id && !usedIds.has(item.id) ? existing.get(item.id) : undefined;
      if (previous) usedIds.add(previous.id);
      rows.push({
        ...(previous ? { id: previous.id } : {}),
        setlistId: id,
        position,
        type: item.type,
        songId: item.type === 'SONG' ? this.required(item.songId, 'Не вибрано пісню') : null,
        themeId: item.themeId ?? null,
        mediaId:
          item.type === 'VIDEO' || item.type === 'IMAGE'
            ? previous
              ? (item.mediaId ?? null) // файл могли видалити з медіатеки
              : item.type === 'VIDEO' && item.youtube
                ? null // відео прямо з YouTube
                : this.required(item.mediaId, 'Не вибрано файл')
            : null,
        orderOverride: item.type === 'SONG' ? (item.orderOverride ?? []) : [],
        presentation:
          item.type === 'PRESENTATION'
            ? await this.presentationFor(teamId, item, previous?.presentation ?? null)
            : Prisma.DbNull,
        title: item.title?.trim() || null,
        text: item.type === 'TEXT' ? (item.text ?? '') : null,
        countdownTo:
          item.type === 'COUNTDOWN'
            ? this.validDate(item.countdownTo, 'Не вказано час відліку')
            : null,
        style: item.style && Object.keys(item.style).length > 0 ? item.style : Prisma.DbNull,
        scripture: item.type === 'SCRIPTURE' ? this.validScripture(item.scripture) : Prisma.DbNull,
        audio:
          item.audio && item.type !== 'HEADER' && this.cueOk(item.audio, tracks)
            ? item.audio
            : Prisma.DbNull,
        duration: item.duration ?? null,
        skipped: item.skipped ?? false,
        showTitle: item.showTitle ?? true,
        stage: this.stageNotes(item.stage, noteImages),
        youtube: item.type === 'VIDEO' && item.youtube ? item.youtube : Prisma.DbNull,
        transpose: item.type === 'SONG' ? (item.transpose ?? 0) : 0,
        showChords: item.showChords ?? true,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // Умова на версію робить перевірку надійною, навіть якщо два вікна зберігають одночасно.
      const claimed = await tx.setlist.updateMany({
        where: { id, revision: current.revision },
        data: { revision: { increment: 1 } },
      });
      if (claimed.count === 0)
        throw new ConflictException('Програму вже змінили в іншому вікні. Оновіть сторінку.');
      await tx.setlistItem.deleteMany({ where: { setlistId: id } });
      await tx.setlistItem.createMany({ data: rows });
    });
    this.events.contentChanged(teamId);
    return this.get(teamId, id);
  }

  /** Пересунути один пункт (з пульта під час показу): одразу після afterId або на початок. */
  async move(teamId: string, id: string, input: SetlistMove): Promise<Setlist> {
    const setlist = await this.prisma.setlist.findFirst({
      where: { id, teamId },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    if (!setlist) throw new NotFoundException('Сетліст не знайдено');
    const moving = setlist.items.find((i) => i.id === input.itemId);
    if (!moving || input.afterId === input.itemId)
      throw new BadRequestException('Елемент сетліста не знайдено');
    const rest = setlist.items.filter((i) => i.id !== moving.id);
    const at = input.afterId === null ? 0 : rest.findIndex((i) => i.id === input.afterId) + 1;
    if (input.afterId !== null && at === 0)
      throw new BadRequestException('Елемент сетліста не знайдено');
    rest.splice(at, 0, moving);
    await this.prisma.$transaction([
      ...rest.flatMap((item, position) =>
        item.position === position
          ? []
          : [this.prisma.setlistItem.update({ where: { id: item.id }, data: { position } })],
      ),
      this.prisma.setlist.update({ where: { id }, data: { revision: { increment: 1 } } }),
    ]);
    this.events.contentChanged(teamId);
    return this.get(teamId, id);
  }

  /** Копія на наступне служіння (типово через тиждень), з шаблону або як шаблон. */
  async duplicate(teamId: string, id: string, input: SetlistDuplicate = {}): Promise<Setlist> {
    const source = await this.prisma.setlist.findFirst({
      where: { id, teamId },
      include: { items: true },
    });
    if (!source) throw new NotFoundException('Сетліст не знайдено');
    await this.assertProfile(teamId, input.profileId);
    const date = input.date
      ? parseDate(input.date)
      : input.asTemplate
        ? source.date
        : new Date(Math.max(source.date.getTime(), Date.now() - WEEK_MS) + WEEK_MS);
    const shift = date.getTime() - source.date.getTime();
    const copy = await this.prisma.setlist.create({
      data: {
        teamId,
        name: input.name ?? source.name,
        profileId: input.profileId === undefined ? source.profileId : input.profileId,
        date,
        isTemplate: input.asTemplate ?? false,
        intro: source.intro ?? Prisma.DbNull,
        items: {
          create: source.items.map((item) => ({
            position: item.position,
            type: item.type,
            songId: item.songId,
            themeId: item.themeId,
            mediaId: item.mediaId,
            orderOverride: item.orderOverride,
            presentation: item.presentation ?? Prisma.DbNull,
            title: item.title,
            text: item.text,
            // відлік — до тієї ж години наступного служіння
            countdownTo: item.countdownTo ? new Date(item.countdownTo.getTime() + shift) : null,
            style: item.style ?? Prisma.DbNull,
            scripture: item.scripture ?? Prisma.DbNull,
            audio: item.audio ?? Prisma.DbNull,
            duration: item.duration,
            skipped: item.skipped,
            showTitle: item.showTitle,
            stage: item.stage ?? Prisma.DbNull,
            youtube: item.youtube ?? Prisma.DbNull,
            transpose: item.transpose,
            showChords: item.showChords,
          })),
        },
      },
    });
    return this.get(teamId, copy.id);
  }

  /** Порожні підказки не зберігаються; чужа або видалена картинка відпадає. */
  private stageNotes(
    value: StageNotes | null | undefined,
    images: Set<string>,
  ): Prisma.InputJsonObject | typeof Prisma.DbNull {
    const mediaId = value?.mediaId && images.has(value.mediaId) ? value.mediaId : null;
    const notes = value?.notes.trim() ?? '';
    return notes || mediaId ? { notes, mediaId } : Prisma.DbNull;
  }

  /** Музика годиться, якщо вона з YouTube або її трек є в медіатеці команди. */
  private cueOk(cue: AudioCue, tracks: Set<string>): boolean {
    return Boolean(cue.youtubeId) || tracks.has(cue.mediaId);
  }

  /** Які з указаних треків справді є в медіатеці команди (видалені просто відпадають). */
  private async ownAudio(
    teamId: string,
    cues: Array<AudioCue | null | undefined>,
  ): Promise<Set<string>> {
    const ids = [...new Set(cues.flatMap((c) => (c?.mediaId ? [c.mediaId] : [])))];
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.media.findMany({
      where: { teamId, type: 'AUDIO', id: { in: ids } },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  private ownIntro(teamId: string, intro: SetlistIntro): Promise<SetlistIntro> {
    return sanitizeIntro(this.prisma, teamId, intro);
  }

  private async assertProfile(teamId: string, profileId: string | null | undefined): Promise<void> {
    if (!profileId) return;
    const count = await this.prisma.serviceProfile.count({ where: { id: profileId, teamId } });
    if (!count) throw new BadRequestException('Тип служіння не знайдено');
  }

  /** Писання: переклад і посилання мають розбиратися вже під час збереження. */
  private validScripture(value: Scripture | null | undefined): Prisma.InputJsonObject {
    if (!value) throw new BadRequestException('Вкажіть посилання на Писання');
    const parsed = parseReference(value.reference);
    // Незаповнений пункт не має заважати зберігати решту програми.
    if (parsed.error && value.reference.trim()) throw new BadRequestException(parsed.error);
    return {
      translation: value.translation,
      reference: value.reference,
      versesPerSlide: value.versesPerSlide ?? 0,
    };
  }

  private validDate(value: string | null | undefined, message: string): Date {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) throw new BadRequestException(message);
    return date;
  }

  private required(value: string | null | undefined, message: string): string {
    if (!value) throw new BadRequestException(message);
    return value;
  }

  /** Копія пункту або повернення видаленого: сторінки мають належати цій команді. */
  private copiedPresentation(teamId: string, item: SetlistItemInput): Presentation | null {
    const prefix = fileUrl(`presentations/${teamId}/`);
    const source = item.presentation;
    if (!source?.pages.every((p) => p.startsWith(prefix) && !p.includes('..'))) return null;
    return { name: source.name, pages: source.pages.map((p) => p.slice(fileUrl('').length)) };
  }

  /** Нова презентація береться з результату завдання імпорту, наявна — лишається як є. */
  private async presentationFor(
    teamId: string,
    item: SetlistItemInput,
    previous: Prisma.JsonValue | null,
  ): Promise<Prisma.InputJsonValue> {
    if (item.presentationJobId) {
      const job = await this.prisma.importJob.findFirst({
        where: { id: item.presentationJobId, teamId, kind: 'presentation', status: 'done' },
      });
      const presentation = readPresentation(job?.result ?? null);
      if (!presentation) throw new BadRequestException('Презентацію ще не оброблено');
      return presentation;
    }
    const kept = readPresentation(previous) ?? this.copiedPresentation(teamId, item);
    if (!kept) throw new BadRequestException('Для презентації потрібен завантажений файл');
    return kept;
  }
}

function parseDate(value: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException('Некоректна дата');
  return date;
}

@Controller('setlists')
export class SetlistsController {
  constructor(private readonly setlists: SetlistsService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<SetlistSummary[]> {
    return this.setlists.list(auth.teamId);
  }

  @Roles(...EDITORS)
  @Post()
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(SetlistCreateZ)) body: SetlistCreate,
  ): Promise<Setlist> {
    return this.setlists.create(auth.teamId, body);
  }

  @Get(':id')
  get(@Auth() auth: AuthContext, @Param('id') id: string): Promise<Setlist> {
    return this.setlists.get(auth.teamId, id);
  }

  @Roles(...EDITORS)
  @Patch(':id')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(SetlistUpdateZ)) body: SetlistUpdate,
  ): Promise<Setlist> {
    return this.setlists.update(auth.teamId, id, body);
  }

  @Roles(...EDITORS)
  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.setlists.remove(auth.teamId, id);
  }

  @Roles(...EDITORS)
  @Put(':id/items')
  saveItems(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(SetlistItemsInputZ)) body: SetlistItemsInput,
  ): Promise<Setlist> {
    return this.setlists.saveItems(auth.teamId, id, body);
  }

  @Roles(...EDITORS)
  @Post(':id/move')
  @HttpCode(200)
  move(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(SetlistMoveZ)) body: SetlistMove,
  ): Promise<Setlist> {
    return this.setlists.move(auth.teamId, id, body);
  }

  @Roles(...EDITORS)
  @Post(':id/duplicate')
  duplicate(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(SetlistDuplicateZ)) body: SetlistDuplicate,
  ): Promise<Setlist> {
    return this.setlists.duplicate(auth.teamId, id, body);
  }
}

@Module({
  controllers: [SetlistsController],
  providers: [SetlistsService],
  exports: [SetlistsService],
})
export class SetlistsModule {}
