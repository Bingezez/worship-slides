// Прогін парсера на корпусі варіантів оформлення (синтетика + реальні сторінки holychords).
// Запуск: pnpm --filter @ws/worker exec tsx src/ai/__tests__/corpus.ts [--real N] > out.txt
import { parseHeuristic } from '../heuristic';
import { holychords } from '../../scrapers/sites/holychords';
import { preClean } from '../../text/preclean';

const SYNTHETIC: Array<[string, string]> = [
  [
    'holychords: акорди над рядками, Приспів: з двокрапкою',
    `Intro: Am F C G

Куплет 1:
Am         F
Ти мій Бог, Ти мій Цар
C              G
Я прославляю Тебе

Приспів:
F       C
Святий, святий
G       Am
Достойний Ти

Куплет 2:
Am         F
Слава Тобі навіки
C              G
Хвала Тобі навіки

Приспів:

Бридж:
F  G  Am
Ти є любов (x4)

Приспів: x2`,
  ],
  [
    'нумеровані куплети «1.», приспів без двокрапки, «Приспів.» як повтор',
    `1. Перший куплет рядок один
Перший куплет рядок два

Приспів
Алілуя, алілуя
Слава Тобі навіки

2. Другий куплет рядок один
Другий куплет рядок два

Приспів.`,
  ],
  [
    'ВЕЛИКИМИ ЛІТЕРАМИ підписи, «ПРИСПІВ 2 р.»',
    `КУПЛЕТ 1
Рядок один
Рядок два

ПРИСПІВ 2 р.
Алілуя
Амінь

КУПЛЕТ 2
Рядок три
Рядок чотири

ПРИСПІВ`,
  ],
  [
    'підписи в квадратних дужках англійською (Ultimate Guitar)',
    `[Verse 1]
Amazing grace how sweet the sound
That saved a wretch like me

[Chorus]
My chains are gone, I've been set free
My God, my Savior has ransomed me

[Verse 2]
The Lord has promised good to me
His word my hope secures

[Chorus]

[Bridge]
And like a flood His mercy reigns
Unending love, amazing grace

[Chorus] x2`,
  ],
  [
    'російські підписи, «Припев:» на одному рядку з текстом, «(2 раза)» у кінці рядка',
    `Куплет 1:
Ты моя скала, моя крепость
Ты мой щит и надежда моя

Припев: Иисус, Иисус, Ты мой Господь (2 раза)
Иисус, Иисус, Ты мой Бог

Куплет 2:
Ты ведёшь меня по дороге
Ты хранишь меня каждый день

Припев`,
  ],
  [
    'без підписів, із повторами (приспів визначається за повтором)',
    `Назва пісні
Автор: Гурт Вірую

Ти велич, Ти слава, Ти честь
Ти Цар над усім

Святий, святий
Достойний Ти

Ти світло, Ти правда, Ти шлях
Ти Бог над усім

Святий, святий
Достойний Ти`,
  ],
  [
    'скорочення: «Пр.», «Купл. 2», «Бр.», номер із дефісом «2-й куплет»',
    `Купл. 1:
Рядок один
Рядок два

Пр.:
Рядок приспіву
Ще рядок приспіву

2-й куплет
Рядок три
Рядок чотири

Пр.

Бр.:
Рядок бриджа`,
  ],
  [
    'повтор рядка в кінці «- 2р.», «/2р/», «×2», «(2х)»',
    `Куплет:
Ти мій Бог - 2р.
Я люблю Тебе /2р/

Приспів:
Святий ×2
Величний (2х)
Достойний (x3)`,
  ],
  [
    'холічордс: Pre-Chorus, Interlude, Ending, Tag, Vamp, Instrumental',
    `Verse 1
Line one
Line two

Pre-Chorus
Pre line

Chorus
Chorus line

Interlude

Verse 2
Line three

Pre-Chorus

Chorus

Tag
Tag line

Ending
End line`,
  ],
  [
    'підписи «Заспів», «Вступ», «Кінець», «Програш», «Модуляція», «Перехід»',
    `Вступ

Заспів:
Рядок заспіву
Ще рядок

Приспів:
Рядок приспіву

Програш

Заспів 2:
Другий заспів

Перехід:
Рядок переходу

Модуляція

Приспів

Кінець:
Останній рядок`,
  ],
  [
    'підпис і номер без крапки «Куплет 1» та «Приспів 2» (різні приспіви)',
    `Куплет 1
А рядок
Б рядок

Приспів 1
Перший приспів

Куплет 2
В рядок

Приспів 2
Другий приспів

Приспів 1`,
  ],
  [
    'усе в один блок без порожніх рядків, підписи з двокрапкою посеред тексту',
    `Куплет 1: Рядок один
Рядок два
Приспів: Рядок приспіву
Ще рядок приспіву
Куплет 2: Рядок три
Рядок чотири
Приспів:`,
  ],
  [
    'нумерація «1)», «2)» та «Приспів (2р)», табуляції і подвійні пробіли',
    `1)	Рядок  один
	Рядок два

Приспів (2р):
Рядок   приспіву

2) Рядок три
Рядок чотири`,
  ],
  [
    'англ.: «Verse 1:» «Chorus:» «Bridge:» з акордами в дужках (Am) усередині рядків',
    `Verse 1:
(Am) Lord I lift (F) Your name on high
(C) Lord I love to (G) sing Your praises

Chorus:
(F) You came from heaven to (G) earth
(C) To show the way

Verse 2:
(Am) I'm so glad You're (F) in my life`,
  ],
  [
    'inline-акорди у квадратних дужках [Am] і [D/F#]',
    `Verse 1
[Am]Lord I lift Your [F]name on high
[C]Lord I love to [G]sing Your praises

Chorus
[F]You came from [D/F#]heaven to [G]earth`,
  ],
  [
    'рядки акордів із «|» та тактами, N.C., повторні знаки |: :|',
    `Intro: | Am | F | C | G |

Куплет 1:
|: Am      F
Я співаю Тобі
   C      G     :|
Ти мій Господь

Приспів:
N.C.
Святий Бог
Am  F  C  G
Святий Бог`,
  ],
  [
    'назва та автор у перших рядках, потім текст без підписів і без повторів',
    `Величаємо Тебе
Слова і музика: Іван Петренко

Величаємо Тебе, Господи
Ти наш Бог

Прославляємо Тебе, Господи
Ти наш Цар`,
  ],
  [
    'лише приспів і куплети з римськими цифрами I, II, III',
    `I
Перший куплет
Рядок

Приспів:
Приспів рядок

II
Другий куплет
Рядок

III
Третій куплет

Приспів`,
  ],
  [
    'Chorus 1 / Chorus 2 / Last Chorus / Final Chorus',
    `Verse 1
Line one

Chorus 1
First chorus

Verse 2
Line two

Chorus 2
Second chorus

Last Chorus
Last chorus line`,
  ],
  [
    'підписи в дужках «(Приспів)», «(2 рази)» окремим рядком після блоку',
    `(Куплет 1)
Рядок один
Рядок два

(Приспів)
Рядок приспіву
(2 рази)

(Куплет 2)
Рядок три`,
  ],
  [
    'текст із рядком «Приспівуючи…» (не підпис) та «Мостом ідемо» (не бридж)',
    `Куплет 1:
Приспівуючи йдемо до Бога
Мостом ідемо через ріку

Приспів:
Алілуя`,
  ],
  [
    'сайт з рекламою та сміттям між секціями',
    `Куплет 1:
Рядок один
Реклама
Рядок два

Поділитися
Приспів:
Рядок приспіву
Коментарі`,
  ],
  [
    'подвійні порожні рядки, пробіли в кінці, CRLF',
    'Куплет 1:\r\nРядок один   \r\n\r\n\r\nПриспів:\r\nРядок приспіву\r\n\r\n\r\n\r\nКуплет 2:\r\nРядок два\r\n',
  ],
  [
    'кожен рядок окремим абзацом (порожній рядок після кожного)',
    `Куплет 1:

Рядок один

Рядок два

Приспів:

Рядок приспіву

Ще рядок`,
  ],
  [
    'підпис «Приспів x2» без тексту після куплета, і «Бридж x3» з текстом',
    `Куплет 1:
Рядок один

Приспів:
Рядок приспіву

Куплет 2:
Рядок два

Приспів x2

Бридж x3:
Рядок бриджа

Приспів`,
  ],
  [
    'англ. підписи з номером і двокрапкою у форматі «V1:», «C:», «B:», «PC:»',
    `V1:
Line one
Line two

PC:
Pre line

C:
Chorus line

V2:
Line three

C:

B:
Bridge line`,
  ],
  [
    'український текст, де куплет починається з числівника «1 Корінфянам…» (не номер)',
    `Куплет 1:
1 Корінфянам каже нам
Любов не минає

Приспів:
Любов`,
  ],
  [
    'підпис «Приспів:» одразу після назви, текст з апострофами та «ʼ»',
    `Моя надія

Приспів:
Ти моя надія, Ти моє життя
Я зʼєднаний з Тобою, Ти мій Бог

Куплет:
Ти мене знайшов, коли я загубивсь
Ти простив мені усе`,
  ],
  [
    'мультимовний: куплети українською, бридж англійською з «Bridge:»',
    `Куплет 1:
Рядок один

Приспів:
Рядок приспіву

Bridge:
Holy, holy
Worthy, worthy

Приспів`,
  ],
  [
    'дві пісні/дві версії тексту підряд (укр / рос) — лише перша має бути',
    `Куплет 1:
Рядок один

Приспів:
Рядок приспіву

---

Куплет 1:
Строка один

Припев:
Строка припева`,
  ],
  [
    'рядки з номером і крапкою посеред куплета (список, не куплети)',
    `Куплет 1:
Він дав нам: 1. життя, 2. надію
І 3. любов

Приспів:
Рядок`,
  ],
];

type Summary = {
  name: string;
  sections: string[];
  order: string[];
  warnings: string[];
  title: string;
};

function summarize(name: string, raw: string, hints = {}): Summary {
  const text = preClean(raw);
  try {
    const song = parseHeuristic(text, hints);
    return {
      name,
      title: song.title,
      sections: song.sections.map(
        (s) =>
          `${s.code}(${s.type[0]}${s.type.slice(1, 3).toLowerCase()},${s.lines.length}): ${s.lines[0]?.slice(0, 32)}`,
      ),
      order: song.order,
      warnings: song.warnings,
    };
  } catch (err) {
    return { name, title: '', sections: [`ERROR ${String(err)}`], order: [], warnings: [] };
  }
}

function print(s: Summary, raw?: string) {
  console.log(`\n### ${s.name}`);
  if (raw)
    console.log(
      raw
        .split('\n')
        .slice(0, 60)
        .map((l) => `    | ${l}`)
        .join('\n'),
    );
  console.log(`  title: ${s.title}`);
  for (const sec of s.sections) console.log(`  - ${sec}`);
  console.log(`  order: ${s.order.join(' ')}`);
  for (const w of s.warnings.slice(1)) console.log(`  ! ${w}`);
}

async function main() {
  const realArg = process.argv.indexOf('--real');
  const realCount = realArg === -1 ? 0 : Number(process.argv[realArg + 1] ?? 20);

  for (const [name, text] of SYNTHETIC) print(summarize(name, text));

  if (realCount > 0) {
    const headers = { 'user-agent': 'Mozilla/5.0 (WorshipSlides corpus check)' };
    const playlist = await (
      await fetch('https://holychords.pro/playlist/8640', { headers })
    ).text();
    const collection = holychords.extractCollection!(
      playlist,
      'https://holychords.pro/playlist/8640',
    );
    const urls = (collection?.songs ?? []).map((s) => s.url).slice(0, realCount);
    console.log(`\n\n==== REAL holychords: ${urls.length} songs`);
    for (const url of urls) {
      await new Promise((r) => setTimeout(r, 400));
      const html = await (await fetch(url, { headers })).text();
      const ex = holychords.extract(html, url);
      if (!ex) {
        console.log(`\n### ${url}: no text`);
        continue;
      }
      print(
        summarize(`${url} — ${ex.title} / ${ex.author}`, ex.rawText, {
          title: ex.title,
          author: ex.author,
        }),
        preClean(ex.rawText),
      );
    }
  }
}

void main();
