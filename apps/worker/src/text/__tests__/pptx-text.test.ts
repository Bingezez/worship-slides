import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { pptxSlides, slideLines, songFromSlides } from '../pptx-text';

const sp = (text: string, ph = '') =>
  `<p:sp><p:nvPr>${ph}</p:nvPr><p:txBody>${text
    .split('|')
    .map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`)
    .join('')}</p:txBody></p:sp>`;

it('слайди читаються в порядку показу, службові написи пропускаються', async () => {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    '<p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst>',
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    '<Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Target="slides/slide2.xml" Id="rId2"/>',
  );
  zip.file(
    'ppt/slides/slide1.xml',
    sp('Рядок один|Рядок &amp; два') + sp('7', '<p:ph type="sldNum"/>'),
  );
  zip.file('ppt/slides/slide2.xml', sp('Добрий завжди'));
  const slides = await pptxSlides(await zip.generateAsync({ type: 'nodebuffer' }));
  expect(slides).toEqual([['Добрий завжди'], ['Рядок один', 'Рядок & два']]);
  expect(songFromSlides(slides, 'x.pptx')).toEqual({
    title: 'Добрий завжди',
    text: 'Рядок один\nРядок & два',
  });
});

it('перенос рядка всередині абзацу; назва з імені файлу', () => {
  const xml = '<p:sp><a:p><a:r><a:t>Раз</a:t></a:r><a:br/><a:r><a:t>Два</a:t></a:r></a:p></p:sp>';
  expect(slideLines(xml)).toEqual(['Раз', 'Два']);
  expect(songFromSlides([['Раз', 'Два']], 'Скажу Ісус.pptx').title).toBe('Скажу Ісус');
});

it('навмисно «кривий» слайд розбирається миттєво', () => {
  const started = Date.now();
  expect(slideLines('<p:sp '.repeat(300_000))).toEqual([]);
  expect(slideLines('<p:sp><a:p>' + '<a:t '.repeat(300_000))).toEqual([]);
  expect(Date.now() - started).toBeLessThan(1500);
});
