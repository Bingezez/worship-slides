import type { SetlistSummary } from '@ws/shared';

/**
 * Пройдені служіння йдуть в архів автоматично: усе, що було до початку сьогоднішнього дня
 * (за часом пристрою). Сьогоднішнє служіння лишається актуальним до кінця доби.
 */
export function splitSetlists(
  setlists: SetlistSummary[],
  now: Date = new Date(),
): { current: SetlistSummary[]; archive: SetlistSummary[] } {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = (s: SetlistSummary) => new Date(s.date).getTime();
  const current = setlists.filter((s) => time(s) >= startOfToday).sort((a, b) => time(a) - time(b)); // найближче — першим
  const archive = setlists.filter((s) => time(s) < startOfToday).sort((a, b) => time(b) - time(a)); // останнє — першим
  return { current, archive };
}
