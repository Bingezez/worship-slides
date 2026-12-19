import type { Prisma } from '@ws/db';
import type {
  Media as MediaDto,
  Song as SongDto,
  Team as TeamDto,
  Theme as ThemeDto,
} from '@ws/shared';
import { DEFAULT_STAGE, SetlistIntroZ, StageOptionsZ } from '@ws/shared';
import { fileUrl, fileUrlOrNull } from './context';

type DbMedia = Prisma.MediaGetPayload<object>;
type DbTheme = Prisma.ThemeGetPayload<{ include: { bgMedia: true } }>;
type DbSong = Prisma.SongGetPayload<{ include: { sections: true } }>;
type DbTeam = Prisma.TeamGetPayload<{ include: { logoMedia: true } }>;

export function toMediaDto(m: DbMedia): MediaDto {
  return {
    id: m.id,
    type: m.type,
    name: m.name,
    url: fileUrl(m.key),
    thumbUrl: fileUrlOrNull(m.thumbKey),
    width: m.width,
    height: m.height,
    size: m.size,
    isLogo: m.isLogo,
    duration: m.duration,
    peaks: Array.isArray(m.peaks)
      ? m.peaks.filter((v): v is number => typeof v === 'number')
      : null,
    createdAt: m.createdAt.toISOString(),
  };
}

export function toThemeDto(t: DbTheme): ThemeDto {
  return {
    id: t.id,
    name: t.name,
    fontFamily: t.fontFamily,
    fontSize: t.fontSize,
    fontWeight: t.fontWeight,
    textColor: t.textColor,
    textShadow: t.textShadow,
    textAlign: t.textAlign as ThemeDto['textAlign'],
    vAlign: t.vAlign as ThemeDto['vAlign'],
    uppercase: t.uppercase,
    maxLines: t.maxLines,
    maxChars: t.maxChars,
    lineHeight: t.lineHeight,
    bgColor: t.bgColor,
    bgMediaId: t.bgMediaId,
    bgOverlay: t.bgOverlay,
    bgBlur: t.bgBlur,
    bgFit: t.bgFit as ThemeDto['bgFit'],
    transitionMs: t.transitionMs,
    paddingX: t.paddingX,
    paddingY: t.paddingY,
    textWidth: t.textWidth,
    plate: t.plate,
    textStroke: t.textStroke,
    letterSpacing: t.letterSpacing,
    bgMedia: t.bgMedia
      ? {
          id: t.bgMedia.id,
          type: t.bgMedia.type,
          url: fileUrl(t.bgMedia.key),
          thumbUrl: fileUrlOrNull(t.bgMedia.thumbKey),
        }
      : null,
  };
}

export function asSlides(value: Prisma.JsonValue): string[][] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((slide): slide is Prisma.JsonArray => Array.isArray(slide))
    .map((slide) => slide.filter((line): line is string => typeof line === 'string'));
}

export function toSongDto(s: DbSong): SongDto {
  return {
    id: s.id,
    title: s.title,
    author: s.author,
    key: s.key,
    tempo: s.tempo,
    videoUrl: s.videoUrl,
    language: s.language,
    sourceUrl: s.sourceUrl,
    ccliNumber: s.ccliNumber,
    order: s.order,
    themeId: s.themeId,
    tags: s.tags,
    hasChords: Boolean(s.chords && typeof s.chords === 'object' && Object.keys(s.chords).length),
    chords:
      s.chords && typeof s.chords === 'object' && !Array.isArray(s.chords)
        ? Object.fromEntries(
            Object.entries(s.chords).filter((e): e is [string, string] => typeof e[1] === 'string'),
          )
        : null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    sections: [...s.sections]
      .sort((a, b) => a.position - b.position)
      .map((sec) => ({
        id: sec.id,
        code: sec.code,
        type: sec.type,
        label: sec.label,
        lines: sec.lines,
        slides: asSlides(sec.slides),
        position: sec.position,
      })),
  };
}

/** Медіа у порядку списку id (відсутні — пропущено). */
export function orderedMedia(ids: string[], media: DbMedia[]): DbMedia[] {
  const byId = new Map(media.map((m) => [m.id, m]));
  return ids.flatMap((id) => {
    const m = byId.get(id);
    return m ? [m] : [];
  });
}

export function toTeamDto(t: DbTeam, startSlideMedia: DbMedia[] = []): TeamDto {
  return {
    id: t.id,
    name: t.name,
    roomCode: t.roomCode,
    defaultThemeId: t.defaultThemeId,
    logoMediaId: t.logoMediaId,
    logoUrl: fileUrlOrNull(t.logoMedia?.key),
    showCcli: t.showCcli,
    startSlide: t.startSlide,
    startSlideText: t.startSlideText,
    stage: StageOptionsZ.catch(DEFAULT_STAGE).parse(t.stage ?? {}),
    intro: SetlistIntroZ.nullable()
      .catch(null)
      .parse(t.intro ?? null),
    startSlideMedia: orderedMedia(t.startSlideMediaIds, startSlideMedia).map((m) => ({
      id: m.id,
      type: m.type,
      name: m.name,
      url: fileUrl(m.key),
      thumbUrl: fileUrlOrNull(m.thumbKey),
    })),
  };
}
