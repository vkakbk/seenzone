// A film series in order. No fetching here, so it can be tested on its own.
export type Part = { id: number; released: string | null };

/** "Dune Collection" is TMDB's way of saying it. */
export const seriesName = (name: string) => name.replace(/\s*[([]?\bcollection\b[)\]]?\s*$/i, "").trim() || name;

/** "The Lord of the Rings: The Two Towers" is "The Two Towers" among its own series. */
export function shortName(film: string, series: string): string {
  const rest = film.toLowerCase().startsWith(series.toLowerCase()) ? film.slice(series.length).match(/^\s*[:\u2013\u2014-]\s*(\S.*)$/)?.[1] : undefined;
  return rest ?? film;
}

/** By release date, with films that have no date yet at the end. */
export const inOrder = <T extends Part>(parts: T[]): T[] => [...parts].sort((a, b) => (a.released ?? "9999").localeCompare(b.released ?? "9999") || a.id - b.id);

/** The first one after the furthest you've seen that's out. If there's none, the first you skipped. Nothing if you haven't started or have seen them all. */
export function nextPart<T extends Part>(ordered: T[], seen: Set<number>, today: string): T | null {
  const furthest = ordered.findLastIndex((p) => seen.has(p.id));
  if (furthest < 0) return null;
  const left = (p: T) => !seen.has(p.id) && !!p.released && p.released <= today;
  return ordered.slice(furthest + 1).find(left) ?? ordered.find(left) ?? null;
}
