import { describe, expect, it } from 'vitest';
import { audioLinks, splitProgramText } from '../program-text';

describe('програма з тексту', () => {
  const now = new Date(2026, 11, 15);
  it('назва й дата з першого рядка', () => {
    const r = splitProgramText(
      'Квартирник четвер 03.12\n\nПрославлення:\n1. Тобі за все слава',
      now,
    );
    expect(r.name).toBe('Квартирник четвер 03.12');
    expect(r.date?.getMonth()).toBe(11);
    expect(r.date?.getDate()).toBe(3);
    expect(r.body).toBe('Прославлення:\n1. Тобі за все слава');
  });
  it('давня дата без року — наступний рік; без назви — увесь текст', () => {
    expect(splitProgramText('Неділя 05.01\nПісня', now).date?.getFullYear()).toBe(2027);
    expect(splitProgramText('1. Пісня\n2. Інша', now)).toMatchObject({ name: null });
    expect(splitProgramText('Прославлення:\n1. А', now).name).toBeNull();
    expect(splitProgramText('Неділя 31.02\nА', now).date).toBeNull();
  });
});

it('audioLinks: YouTube і пісні Spotify, решта окремо', () => {
  const t =
    'https://youtu.be/dQw4w9WgXcQ\nhttps://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=1 ' +
    'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M https://youtu.be/dQw4w9WgXcQ';
  const r = audioLinks(t);
  expect(r.links).toHaveLength(2);
  expect(r.bad).toEqual(['https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M']);
});
