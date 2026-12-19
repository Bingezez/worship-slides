import { expect, it } from 'vitest';
import { chordKey } from '@ws/shared';
import { extractChords } from '../chords';

it('акорди беруться з рядка над словами', () => {
  const raw =
    'Куплет 1:\nAm       F\nПерший рядок пісні\n   C    G\nДругий рядок\n\nПриспів:\nБез акордів\n|: :|\nПісля повтору';
  expect(extractChords(raw)).toEqual({
    [chordKey('Перший рядок пісні')]: 'Am F',
    [chordKey('Другий рядок')]: 'C G',
  });
});
