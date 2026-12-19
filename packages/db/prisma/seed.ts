// Початкові дані для розробки: 1 команда, 1 тема, 1 адміністратор, 1 демо-пісня.
import { generateRoomCode, getPrisma, hashPassword, normalizeSearchText } from '../src/index';

const EMAIL = 'admin@example.com';
const PASSWORD = 'admin12345';

async function main() {
  const prisma = getPrisma();
  if (await prisma.user.findUnique({ where: { email: EMAIL } })) {
    console.log(`Дані вже є. Вхід: ${EMAIL} / ${PASSWORD}`);
    return;
  }

  const team = await prisma.team.create({
    data: { name: 'Моя церква', roomCode: generateRoomCode() },
  });
  const theme = await prisma.theme.create({ data: { teamId: team.id, name: 'Стандартна' } });
  await prisma.team.update({ where: { id: team.id }, data: { defaultThemeId: theme.id } });
  await prisma.user.create({
    data: {
      email: EMAIL,
      name: 'Адміністратор',
      passwordHash: await hashPassword(PASSWORD),
      memberships: { create: { teamId: team.id, role: 'ADMIN' } },
    },
  });

  const sections = [
    {
      code: 'V1',
      type: 'VERSE' as const,
      label: 'Куплет 1',
      lines: [
        'Це перший рядок демо-пісні',
        'А це її другий рядок',
        'Третій рядок першого куплета',
        'І четвертий на завершення',
      ],
    },
    {
      code: 'C',
      type: 'CHORUS' as const,
      label: 'Приспів',
      lines: ['Це приспів демо-пісні', 'Він повторюється двічі'],
    },
    {
      code: 'V2',
      type: 'VERSE' as const,
      label: 'Куплет 2',
      lines: ['Другий куплет починається тут', 'І продовжується далі'],
    },
  ];
  await prisma.song.create({
    data: {
      teamId: team.id,
      title: 'Демо-пісня',
      author: 'Worship Slides',
      order: ['V1', 'C', 'V2', 'C'],
      tags: ['демо'],
      searchText: normalizeSearchText(
        'Демо-пісня',
        'Worship Slides',
        ...sections.flatMap((s) => s.lines),
      ),
      sections: {
        create: sections.map((s, position) => {
          const slides: string[][] = [];
          for (let i = 0; i < s.lines.length; i += 2) slides.push(s.lines.slice(i, i + 2));
          return { ...s, slides, position };
        }),
      },
    },
  });

  console.log(`Готово. Вхід: ${EMAIL} / ${PASSWORD}  ·  кімната: ${team.roomCode}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => getPrisma().$disconnect());
