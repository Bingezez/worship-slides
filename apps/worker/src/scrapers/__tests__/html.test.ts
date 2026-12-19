import { describe, expect, it } from 'vitest';
import { preClean } from '../../text/preclean';
import { extractGeneric, htmlToText, parseHtml } from '../html';
import type { SiteAdapter } from '../base.adapter';
import { findAdapter, isCopyProhibited } from '../registry';

describe('htmlToText', () => {
  it('зберігає переноси рядків з <br> і блоків', () => {
    const doc = parseHtml('<div><p>Рядок 1<br>Рядок 2</p><p>Рядок 3</p><script>x()</script></div>');
    expect(htmlToText(doc.body)).toBe('Рядок 1\nРядок 2\n\nРядок 3');
  });

  it('пропускає приховані елементи', () => {
    const doc = parseHtml(
      '<h2>Назва <span class="d-none">водяний знак</span><span style="display: none">x</span><i hidden>y</i></h2>',
    );
    expect(htmlToText(doc.body)).toBe('Назва');
  });

  it('зберігає форматування всередині <pre>', () => {
    const doc = parseHtml('<pre>Am   F\nСвят Господь\n\nC G\nСвят навіки</pre>');
    expect(htmlToText(doc.body)).toBe('Am F\nСвят Господь\n\nC G\nСвят навіки');
  });
});

describe('extractGeneric', () => {
  it('знаходить блок із текстом пісні серед меню та сміття', () => {
    const html = `<html><head><title>Пісня про радість | Сайт</title></head><body>
      <nav><a href="/">Головна</a><a href="/songs">Пісні</a></nav>
      <h1>Пісня про радість</h1>
      <div class="song-lyrics">Перший рядок пісні<br>Другий рядок пісні<br><br>Приспів звучить тут<br>І ще один рядок приспіву<br>Останній рядок тексту пісні</div>
      <footer>© 2026 Усі права захищено</footer></body></html>`;
    const result = extractGeneric(html, 'https://example.com/song/1');
    expect(result?.title).toBe('Пісня про радість');
    expect(result?.rawText).toBe(
      'Перший рядок пісні\nДругий рядок пісні\n\nПриспів звучить тут\nІ ще один рядок приспіву\nОстанній рядок тексту пісні',
    );
  });

  it('повертає null для порожньої сторінки', () => {
    expect(
      extractGeneric('<html><body><nav>Меню</nav></body></html>', 'https://example.com/'),
    ).toBeNull();
  });
});

describe('реєстр адаптерів', () => {
  const fake: SiteAdapter = {
    domains: ['songs.example'],
    needsBrowser: false,
    extract(html, url) {
      const lyrics = parseHtml(html, url).querySelector('pre.lyrics');
      return lyrics ? { title: 'З адаптера', rawText: htmlToText(lyrics) } : null;
    },
  };

  it('знаходить адаптер за доменом (з www, піддоменом і без)', () => {
    expect(findAdapter('songs.example', [fake])).toBe(fake);
    expect(findAdapter('www.songs.example', [fake])).toBe(fake);
    expect(findAdapter('m.songs.example', [fake])).toBe(fake);
    expect(findAdapter('example.com', [fake])).toBeNull();
    expect(findAdapter('notsongs.example', [fake])).toBeNull();
  });

  it('адаптер дістає текст; акорди прибирає pre-clean', () => {
    const html =
      '<html><body><pre class="lyrics">1 куплет:\nG  Em  C  D\nПерший рядок\nДругий рядок</pre></body></html>';
    const result = findAdapter('songs.example', [fake])!.extract(html, 'https://songs.example/1');
    expect(result?.title).toBe('З адаптера');
    expect(preClean(result!.rawText)).toBe('1 куплет:\nПерший рядок\nДругий рядок');
  });

  it('адаптер повертає null, якщо сторінку не розпізнано', () => {
    expect(fake.extract('<html><body></body></html>', 'https://songs.example/1')).toBeNull();
  });

  it('список заборонених сайтів: порожній за замовчуванням, працює з піддоменами', () => {
    expect(isCopyProhibited('example.com')).toBe(false);
    expect(isCopyProhibited('songs.example', ['songs.example'])).toBe(true);
    expect(isCopyProhibited('www.songs.example', ['songs.example'])).toBe(true);
  });
});

describe('адаптер holychords', () => {
  const song = `<html><head><title>x</title></head><body>
    <h2 class="t-worship-leader__marquee__headline mb-0">Дотик Неба
      <span style="top:-6px" class="d-none">мы запрещаем что либо копировать с нашего сайта </span></h2>
    <h5 class="t-worship-leader__marquee__headline"><a href="/artist/1">GN Worship</a></h5>
    <iframe class="mb-3 noprint video-box" src="https://www.youtube.com/embed/XNjYWN4ESc8?playsinline=1"></iframe>
    <pre class="d-none info_song">Дотик Неба GN Worship</pre>
    <pre id="music_text" style="font-size:14px;" class="A" itemprop="lyrics">Intro:
Aadd9   C#m7  E   Hsus

 Куплет:
Aadd9
Перший рядок
C#m7
Другий рядок

 Приспів:
E   Hsus
Рядок приспіву

Пост-Приспів:
A
Останній рядок</pre>
    <span><i class="fas fa-wave-square mx-1"></i><b>BPM:</b> 140   </span>
  </body></html>`;

  it('дістає назву без водяного знака, виконавця, тональність, BPM і відео', () => {
    const adapter = findAdapter('holychords.pro')!;
    const result = adapter.extract(song, 'https://holychords.pro/13119')!;
    expect(result).toMatchObject({
      title: 'Дотик Неба',
      author: 'GN Worship',
      key: 'A',
      tempo: 140,
      videoUrl: 'https://www.youtube.com/watch?v=XNjYWN4ESc8',
    });
    expect(preClean(result.rawText)).toBe(
      'Intro:\n\nКуплет:\nПерший рядок\nДругий рядок\n\nПриспів:\nРядок приспіву\n\nПост-Приспів:\nОстанній рядок',
    );
    expect(adapter.extractCollection!(song, 'https://holychords.pro/13119')).toBeNull();
  });

  it('розбирає плейлист у перелік пісень', () => {
    const playlist = `<html><head><title>Плейлист Осінь 2023</title></head><body>
      <h2 class="t-worship-leader__marquee__headline mb-2">Осінь 2023</h2>
      <div id="audio1" class="music_item media"><a href="javascript://" class="play"></a>
        <div class="media-body text-truncate"><a href="/13119">Дотик Неба</a>
          <div class="text-muted text-truncate w-100">GN Worship <span class="small"><span class="audio-timer"></span></span></div></div></div>
      <div id="audio2" class="music_item media">
        <div class="media-body"><a href="https://holychords.pro/555">Друга пісня</a><div class="text-muted"></div></div></div>
      <div id="audio3" class="music_item media">
        <div class="media-body"><a href="/555">Друга пісня (дубль)</a></div></div>
    </body></html>`;
    const result = findAdapter('holychords.pro')!.extractCollection!(
      playlist,
      'https://holychords.pro/playlist/8640',
    )!;
    expect(result.name).toBe('Осінь 2023');
    expect(result.songs).toEqual([
      { url: 'https://holychords.pro/13119', title: 'Дотик Неба', author: 'GN Worship' },
      { url: 'https://holychords.pro/555', title: 'Друга пісня', author: null },
    ]);
  });
});
