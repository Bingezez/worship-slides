import { describe, expect, it } from 'vitest';
import type { SetlistSummary } from '@ws/shared';
import { splitSetlists } from '../setlist-archive';

const at = (id: string, date: Date): SetlistSummary => ({
  id,
  name: id,
  date: date.toISOString(),
  itemCount: 0,
  isTemplate: false,
  profile: null,
  createdAt: date.toISOString(),
});

describe('splitSetlists', () => {
  const now = new Date(2026, 9, 3, 15, 0); // 3 жовтня, 15:00 за місцевим часом

  it('минулі дні — в архів, сьогодні й майбутнє — актуальні', () => {
    const { current, archive } = splitSetlists(
      [
        at('учора', new Date(2026, 9, 2, 23, 59)),
        at('сьогодні-вранці', new Date(2026, 9, 3, 10, 0)),
        at('сьогодні-опівночі', new Date(2026, 9, 3, 0, 0)),
        at('неділя', new Date(2026, 9, 4, 10, 0)),
        at('давно', new Date(2026, 8, 1, 10, 0)),
      ],
      now,
    );
    expect(current.map((s) => s.id)).toEqual(['сьогодні-опівночі', 'сьогодні-вранці', 'неділя']);
    expect(archive.map((s) => s.id)).toEqual(['учора', 'давно']);
  });

  it('порожній список', () => {
    expect(splitSetlists([], now)).toEqual({ current: [], archive: [] });
  });
});
