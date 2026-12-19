import { Injectable } from '@nestjs/common';
import type { Prisma } from '@ws/db';
import {
  formatReference,
  parseReference,
  type BibleVerse,
  type LiveDeck,
  type LiveItem,
  type LiveSlide,
  type Passage,
  type AudioCue,
  type LiveAudio,
  type SetlistIntro,
  type Theme,
  chordKey,
  transposeChord,
  transposeLine,
  usesGermanB,
  DEFAULT_STAGE,
  StageOptionsZ,
  type StageOptions,
} from '@ws/shared';
import { buildDeck, textToSlides } from '@ws/slide-engine';
import { fileUrl, fileUrlOrNull } from '../../common/context';
import { PrismaService } from '../../common/core.module';
import { asSlides, orderedMedia, toThemeDto } from '../../common/mappers';
import { BibleService } from '../bible/bible.module';
import {
  readAudio,
  readIntro,
  readStage,
  readYoutube,
  readPresentation,
  readScripture,
  readStyle,
} from '../setlists/setlists.module';

type DbSong = Prisma.SongGetPayload<{ include: { sections: true } }>;
type DbProfile = Prisma.ServiceProfileGetPayload<{ include: { logoMedia: true } }>;

/** Скільки символів тексту вміщується на слайд Писання без зменшення шрифту. */
const SCRIPTURE_SLIDE_CHARS = 330;

/**
 * Групує вірші по слайдах: задана кількість на слайд або автоматично за довжиною
 * (короткі вірші — по кілька, довгі — по одному). Межа розділу завжди починає новий слайд.
 */
export function scriptureSlides(verses: BibleVerse[], perSlide: number): BibleVerse[][] {
  const slides: BibleVerse[][] = [];
  let current: BibleVerse[] = [];
  let chars = 0;
  for (const verse of verses) {
    const prev = current[current.length - 1];
    const newChapter = prev && (prev.book !== verse.book || prev.chapter !== verse.chapter);
    const full =
      perSlide > 0
        ? current.length >= perSlide
        : current.length > 0 && chars + verse.text.length > SCRIPTURE_SLIDE_CHARS;
    if (current.length > 0 && (newChapter || full)) {
      slides.push(current);
      current = [];
      chars = 0;
    }
    current.push(verse);
    chars += verse.text.length;
  }
  if (current.length > 0) slides.push(current);
  return slides;
}

/** Уривок для підпису слайда: книга, розділ, діапазон віршів групи. */
function groupPassages(group: BibleVerse[]): Passage[] {
  const first = group[0]!;
  const last = group[group.length - 1]!;
  return [{ book: first.book, chapter: first.chapter, from: first.verse, to: last.verse }];
}

type TeamBase = {
  themes: Record<string, Theme>;
  defaultThemeId: string | null;
  logoUrl: string | null;
  showCcli: boolean;
  teamName: string;
  startSlide: boolean;
  startSlideText: string | null;
  /** Статичні слайди-зображення після титульного (у порядку показу). */
  startSlideImages: Array<{ url: string }>;
  stage: StageOptions;
  /** Спільний вступ команди (новий вигляд); null — старий стартовий слайд. */
  intro: SetlistIntro | null;
};

/** id стартового слайда в деці (не елемент сетліста в БД). */
export const startItemId = (setlistId: string) => `start:${setlistId}`;

/** Збирає «деку» — усе, що потрібно пульту, екрану та експорту для показу. */
@Injectable()
export class DeckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bible: BibleService,
  ) {}

  /**
   * @param withStartSlide показ починається зі стартового (титульного) слайда, якщо його
   *   ввімкнено в налаштуваннях команди; для експорту в PDF/PPTX він не додається.
   */
  async forSetlist(
    teamId: string,
    setlistId: string,
    withStartSlide = false,
  ): Promise<LiveDeck | null> {
    const setlist = await this.prisma.setlist.findFirst({
      where: { id: setlistId, teamId },
      include: {
        profile: { include: { logoMedia: true } },
        items: {
          where: { skipped: false },
          orderBy: { position: 'asc' },
          include: { song: { include: { sections: true } }, media: true },
        },
      },
    });
    if (!setlist) return null;
    const base = await this.base(teamId, setlist.profile);

    // Писання: вірші всіх уривків одним проходом.
    const versesByItem = new Map<string, BibleVerse[]>();
    const translations = await this.prisma.bibleTranslation.findMany({
      select: { id: true, name: true },
    });
    for (const item of setlist.items) {
      const scripture = item.type === 'SCRIPTURE' ? readScripture(item.scripture) : null;
      if (!scripture) continue;
      const parsed = parseReference(scripture.reference);
      if (parsed.error) continue;
      versesByItem.set(item.id, await this.bible.versesFor(scripture.translation, parsed.passages));
    }

    const items: LiveItem[] = setlist.items.map((item) => {
      switch (item.type) {
        case 'SONG':
          return item.song
            ? {
                ...songItem(
                  item.id,
                  item.song,
                  item.themeId,
                  item.orderOverride,
                  base.showCcli,
                  item.transpose,
                  item.showChords,
                ),
                // своя назва в списку; на екран вона не потрапляє
                ...(item.title ? { title: item.title, subtitle: item.song.title } : {}),
              }
            : emptyItem(item.id, 'SONG', 'Пісню видалено');
        case 'TEXT': {
          const slides = textToSlides(item.text ?? '');
          const title = item.title || slides[0]?.[0] || 'Оголошення';
          return {
            id: item.id,
            type: 'TEXT',
            title,
            // у списку пульта: назва — для ведучого, нижче — що справді побачать глядачі
            subtitle:
              slides.length > 0
                ? `на екрані: ${slides[0]!.join(' / ')}`
                : item.showTitle
                  ? null
                  : 'на екрані: лише фон',
            themeId: item.themeId,
            slides:
              slides.length === 0 && !item.showTitle
                ? [{ kind: 'blank' }]
                : (slides.length > 0 ? slides : [[title]]).map((lines): LiveSlide => ({
                    kind: 'text',
                    lines,
                  })),
          };
        }
        case 'PRESENTATION': {
          const presentation = readPresentation(item.presentation);
          return {
            id: item.id,
            type: 'PRESENTATION',
            title: item.title || presentation?.name || 'Презентація',
            subtitle: presentation ? `${presentation.pages.length} стор.` : null,
            themeId: item.themeId,
            slides: (presentation?.pages ?? []).map((key): LiveSlide => ({
              kind: 'image',
              url: fileUrl(key),
            })),
          };
        }
        case 'VIDEO': {
          const youtube = readYoutube(item.youtube);
          if (youtube)
            return {
              id: item.id,
              type: 'VIDEO',
              title: item.title || 'Відео з YouTube',
              subtitle: 'YouTube',
              themeId: item.themeId,
              slides: [
                {
                  kind: 'video',
                  url: '',
                  posterUrl: `https://i.ytimg.com/vi/${youtube.id}/hqdefault.jpg`,
                  name: item.title || 'Відео з YouTube',
                  youtubeId: youtube.id,
                  start: youtube.start,
                },
              ],
            };
          return {
            id: item.id,
            type: 'VIDEO',
            title: item.title || item.media?.name || 'Відео',
            subtitle: 'відео',
            themeId: item.themeId,
            slides: item.media
              ? [
                  {
                    kind: 'video',
                    url: fileUrl(item.media.key),
                    posterUrl: fileUrlOrNull(item.media.thumbKey),
                    name: item.media.name,
                  },
                ]
              : [],
          };
        }
        case 'SCRIPTURE': {
          const scripture = readScripture(item.scripture);
          const verses = scripture ? (versesByItem.get(item.id) ?? []) : [];
          const reference = scripture
            ? formatReference(parseReference(scripture.reference).passages)
            : 'Писання';
          const translationName =
            translations.find((t) => t.id === scripture?.translation)?.name ??
            scripture?.translation;
          return {
            id: item.id,
            type: 'SCRIPTURE',
            title: item.title || reference,
            subtitle: translationName ?? null,
            themeId: item.themeId,
            slides: scriptureSlides(verses, scripture?.versesPerSlide ?? 0).map(
              (group): LiveSlide => ({
                kind: 'scripture',
                verses: group.map((v) => ({ n: v.verse, text: v.text })),
                reference: `${formatReference(groupPassages(group), 'short')}${translationName ? ` · ${translationName}` : ''}`,
              }),
            ),
          };
        }
        case 'COUNTDOWN': {
          const until = item.countdownTo ?? setlist.date;
          return {
            id: item.id,
            type: 'COUNTDOWN',
            title: item.title || 'Зворотний відлік',
            subtitle: until.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }),
            themeId: item.themeId,
            slides: [
              {
                kind: 'countdown',
                until: until.toISOString(),
                title: item.title || 'До початку служіння',
                finished: 'Починаємо!',
              },
            ],
          };
        }
        case 'IMAGE':
          return {
            id: item.id,
            type: 'IMAGE',
            title: item.title || item.media?.name || 'Картинка',
            subtitle: null,
            themeId: item.themeId,
            slides: item.media ? [{ kind: 'image', url: fileUrl(item.media.key) }] : [],
          };
        case 'HEADER':
          return emptyItem(item.id, 'HEADER', item.title || 'Розділ');
        case 'AUDIO':
          return {
            id: item.id,
            type: 'AUDIO',
            title: item.title || 'Музика',
            subtitle: 'музика',
            themeId: item.themeId,
            slides: [{ kind: 'blank' }],
          };
        case 'BLANK':
          return {
            id: item.id,
            type: 'BLANK',
            title: item.title || 'Фон без слів',
            subtitle: null,
            themeId: item.themeId,
            slides: [{ kind: 'blank' }],
          };
      }
    });

    // Стиль елемента поверх теми: фон за id → посилання на медіа.
    const styleMediaIds = setlist.items.flatMap((item) => {
      const style = readStyle(item.style);
      return style?.bgMediaId ? [style.bgMediaId] : [];
    });
    const styleMedia =
      styleMediaIds.length > 0
        ? await this.prisma.media.findMany({ where: { teamId, id: { in: styleMediaIds } } })
        : [];
    for (const [i, item] of setlist.items.entries()) {
      const style = readStyle(item.style);
      if (!style) continue;
      const media = style.bgMediaId ? styleMedia.find((m) => m.id === style.bgMediaId) : null;
      items[i]!.style = {
        ...style,
        ...(style.bgMediaId !== undefined
          ? {
              bgMedia: media
                ? {
                    id: media.id,
                    type: media.type,
                    url: fileUrl(media.key),
                    thumbUrl: fileUrlOrNull(media.thumbKey),
                  }
                : null,
            }
          : {}),
      };
    }

    // Музика пунктів і вступу.
    const intro = readIntro(setlist.intro) ?? base.intro;
    const cues = setlist.items.map((item) => readAudio(item.audio));
    const trackIds = [...cues, intro?.audio ?? null].flatMap((c) =>
      c?.mediaId ? [c.mediaId] : [],
    );
    const tracks = new Map(
      (trackIds.length > 0
        ? await this.prisma.media.findMany({
            where: { teamId, type: 'AUDIO', id: { in: trackIds } },
          })
        : []
      ).map((m) => [m.id, m]),
    );
    const liveAudio = (cue: AudioCue | null): LiveAudio | null => {
      if (cue?.youtubeId)
        return { ...cue, url: '', name: cue.name || 'Музика з YouTube', duration: null };
      const track = cue ? tracks.get(cue.mediaId) : undefined;
      return cue && track
        ? { ...cue, url: fileUrl(track.key), name: track.name, duration: track.duration }
        : null;
    };
    cues.forEach((cue, i) => (items[i]!.audio = liveAudio(cue)));

    // Для екрана співаків: підказки, картинка з нотами, тональність і темп.
    const notes = setlist.items.map((item) => readStage(item.stage));
    const noteIds = notes.flatMap((n) => (n?.mediaId ? [n.mediaId] : []));
    const noteImages = new Map(
      (noteIds.length > 0
        ? await this.prisma.media.findMany({
            where: { teamId, type: 'IMAGE', id: { in: noteIds } },
          })
        : []
      ).map((m) => [m.id, m]),
    );
    setlist.items.forEach((item, i) => {
      const note = notes[i];
      // тональність із урахуванням зсуву, вибраного для цієї програми
      const german = usesGermanB(item.song?.key, ...Object.values(songChords(item.song)));
      const key = item.song?.key ? transposeChord(item.song.key, item.transpose, german) : null;
      const tempo = item.song?.tempo ?? null;
      if (!note && !key && !tempo) return;
      items[i]!.stage = {
        notes: note?.notes ?? '',
        imageUrl: fileUrlOrNull(noteImages.get(note?.mediaId ?? '')?.key),
        key,
        tempo,
      };
    });

    if (!withStartSlide) {
      // В експорті музика не має що показувати.
      return {
        setlistId: setlist.id,
        name: setlist.name,
        items: items.filter((i) => i.type !== 'AUDIO' && i.type !== 'HEADER'),
        themes: base.themes,
        defaultThemeId: base.defaultThemeId,
        logoUrl: base.logoUrl,
        builtAt: Date.now(),
      };
    }

    let logoUrl = base.logoUrl;
    let splashUrl = base.startSlideImages[0]?.url ?? null;
    if (intro) {
      const slides = await this.introSlides(teamId, intro, setlist, base);
      const image = slides.find((slide) => slide.kind === 'image');
      splashUrl = image?.kind === 'image' ? image.url : null;
      // Вступ без титулу: його картинка слугує і логотипом програми.
      if (splashUrl && !intro.blocks.some((b) => b.type === 'title')) logoUrl = splashUrl;
      // Режим «Лого» (клавіша L) показує логотип цієї програми.
      for (const slide of slides) {
        if (slide.kind === 'title' && slide.logoUrl) {
          logoUrl = slide.logoUrl;
          break;
        }
      }
      if (slides.length > 0 || intro.audio) {
        items.unshift({
          id: startItemId(setlist.id),
          type: 'TEXT',
          title: 'Вступ',
          subtitle: null,
          themeId: null,
          audio: liveAudio(intro.audio),
          slides: slides.length > 0 ? slides : [{ kind: 'blank' }],
        });
      }
    } else if (base.startSlide) {
      const custom = base.startSlideText?.trim();
      items.unshift({
        id: startItemId(setlist.id),
        type: 'TEXT',
        title: 'Стартовий слайд',
        subtitle: null,
        themeId: null,
        slides: [
          {
            kind: 'title',
            title: custom || setlist.name,
            subtitle: custom ? setlist.name : base.teamName,
            logoUrl: base.logoUrl,
          },
          // статичні слайди (QR-код, оголошення…) — у тому ж стартовому блоці
          ...base.startSlideImages.map((img): LiveSlide => ({ kind: 'image', url: img.url })),
        ],
      });
    }

    return {
      setlistId: setlist.id,
      name: setlist.name,
      items,
      themes: base.themes,
      defaultThemeId: base.defaultThemeId,
      logoUrl,
      splashUrl,
      stage: base.stage,
      builtAt: Date.now(),
    };
  }

  /** Слайди власного вступу програми. */
  private async introSlides(
    teamId: string,
    intro: SetlistIntro,
    setlist: { name: string; date: Date },
    base: TeamBase,
  ): Promise<LiveSlide[]> {
    const ids = intro.blocks.flatMap((b) =>
      b.type === 'image' ? [b.mediaId] : b.type === 'title' && b.logoMediaId ? [b.logoMediaId] : [],
    );
    const images = new Map(
      (await this.prisma.media.findMany({ where: { teamId, type: 'IMAGE', id: { in: ids } } })).map(
        (m) => [m.id, m],
      ),
    );
    return intro.blocks.flatMap((block): LiveSlide[] => {
      switch (block.type) {
        case 'title':
          return [
            {
              kind: 'title',
              title: block.title.trim() || setlist.name,
              subtitle: block.subtitle.trim() || base.teamName,
              logoUrl: block.showLogo
                ? (fileUrlOrNull(images.get(block.logoMediaId ?? '')?.key) ?? base.logoUrl)
                : null,
            },
          ];
        case 'image': {
          const media = images.get(block.mediaId);
          return media ? [{ kind: 'image', url: fileUrl(media.key) }] : [];
        }
        case 'countdown':
          return [
            {
              kind: 'countdown',
              until: setlist.date.toISOString(),
              title: block.title.trim() || 'До початку служіння',
              finished: 'Починаємо!',
            },
          ];
        case 'text':
          return textToSlides(block.text).map((lines): LiveSlide => ({ kind: 'text', lines }));
      }
    });
  }

  /** Дека з однієї пісні — для експорту окремої пісні. */
  async forSong(teamId: string, songId: string): Promise<LiveDeck | null> {
    const song = await this.prisma.song.findFirst({
      where: { id: songId, teamId },
      include: { sections: true },
    });
    if (!song) return null;
    const base = await this.base(teamId);
    return {
      setlistId: `song:${song.id}`,
      name: song.title,
      items: [songItem(song.id, song, null, [], base.showCcli)],
      themes: base.themes,
      defaultThemeId: base.defaultThemeId,
      logoUrl: base.logoUrl,
      builtAt: Date.now(),
    };
  }

  /**
   * @param profile тип служіння (недільне, молодіжне…): його тема, логотип і текст
   *   стартового слайда мають перевагу над налаштуваннями команди.
   */
  private async base(teamId: string, profile: DbProfile | null = null): Promise<TeamBase> {
    const [team, themes] = await Promise.all([
      this.prisma.team.findUniqueOrThrow({ where: { id: teamId }, include: { logoMedia: true } }),
      this.prisma.theme.findMany({ where: { teamId }, include: { bgMedia: true } }),
    ]);
    const startMedia = await this.prisma.media.findMany({
      where: { teamId, id: { in: team.startSlideMediaIds }, type: 'IMAGE' },
    });
    const profileTheme = profile?.themeId && themes.some((t) => t.id === profile.themeId);
    return {
      themes: Object.fromEntries(themes.map((t) => [t.id, toThemeDto(t)])),
      defaultThemeId: profileTheme ? profile!.themeId : team.defaultThemeId,
      logoUrl: fileUrlOrNull(profile?.logoMedia?.key ?? team.logoMedia?.key),
      showCcli: team.showCcli,
      teamName: profile?.name ?? team.name,
      startSlide: team.startSlide,
      startSlideText: profile?.startSlideText ?? team.startSlideText,
      startSlideImages: orderedMedia(team.startSlideMediaIds, startMedia).map((m) => ({
        url: fileUrl(m.key),
      })),
      stage: StageOptionsZ.catch(DEFAULT_STAGE).parse(team.stage ?? {}),
      intro: readIntro(team.intro),
    };
  }
}

/** Акорди пісні з БД: { ключ рядка → акорди }. */
function songChords(
  song: { chords: Prisma.JsonValue | null } | null | undefined,
): Record<string, string> {
  const raw = song?.chords;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string'),
  );
}

function emptyItem(id: string, type: LiveItem['type'], title: string): LiveItem {
  return { id, type, title, subtitle: null, themeId: null, slides: [] };
}

function songItem(
  id: string,
  song: DbSong,
  itemThemeId: string | null,
  orderOverride: string[],
  showCcli: boolean,
  transpose = 0,
  showChords = true,
): LiveItem {
  const chords = showChords ? songChords(song) : {};
  const german = usesGermanB(song.key, ...Object.values(chords));
  const hasChords = Object.keys(chords).length > 0;
  /** Акорди рядка: точний збіг або рядок, що починається так само (перенесений на слайді). */
  const chordsOf = (line: string): string => {
    const key = chordKey(line);
    const found =
      chords[key] ??
      (key.length > 8 ? Object.entries(chords).find(([k]) => k.startsWith(key))?.[1] : undefined);
    return found ? transposeLine(found, transpose, german) : '';
  };
  const deck = buildDeck(
    {
      order: song.order,
      sections: song.sections.map((s) => ({ ...s, slides: asSlides(s.slides) })),
    },
    orderOverride,
  );
  // Рядок ліцензії на останньому слайді (розділ 13.3).
  const footer =
    showCcli && song.ccliNumber
      ? [`«${song.title}»`, song.author, `CCLI № ${song.ccliNumber}`].filter(Boolean).join(' · ')
      : null;

  return {
    id,
    type: 'SONG',
    songId: song.id,
    title: song.title,
    subtitle: [song.author, song.key].filter(Boolean).join(' · ') || null,
    // Пріоритет теми: елемент сетліста → пісня → (далі) тема команди.
    themeId: itemThemeId ?? song.themeId,
    slides: deck.map((slide, i): LiveSlide => ({
      kind: 'lyrics',
      lines: slide.lines,
      ...(hasChords ? { chords: slide.lines.map(chordsOf) } : {}),
      sectionCode: slide.sectionCode,
      sectionLabel: slide.sectionLabel,
      isFirstOfSection: slide.isFirstOfSection,
      footer: i === deck.length - 1 ? footer : null,
    })),
  };
}
