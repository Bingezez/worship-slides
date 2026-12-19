import { normalizeSearchText, type PrismaClient } from '@ws/db';
import type { ImportedSong } from '@ws/shared';

/** Збереження імпортованої пісні в бібліотеку (те саме, що робить POST /songs після рев'ю). */
export async function saveImportedSong(
  prisma: PrismaClient,
  teamId: string,
  song: ImportedSong,
  tags: string[],
): Promise<string> {
  const sections = song.sections.map((s, position) => ({
    code: s.code,
    type: s.type,
    label: s.label,
    lines: s.lines,
    slides: s.slides,
    position,
  }));
  const created = await prisma.song.create({
    data: {
      teamId,
      title: song.title,
      author: song.author,
      key: song.key,
      tempo: song.tempo ?? null,
      videoUrl: song.videoUrl ?? null,
      language: song.language,
      sourceUrl: song.sourceUrl,
      tags,
      chords: song.chords && Object.keys(song.chords).length > 0 ? song.chords : undefined,
      order: song.order,
      searchText: normalizeSearchText(song.title, song.author, ...sections.flatMap((s) => s.lines)),
      sections: { create: sections },
    },
  });
  return created.id;
}
