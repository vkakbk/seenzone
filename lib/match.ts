// Deciding whether a film from someone's file is the same as one TMDB found.

type Found = { title?: string; original_title?: string; release_date?: string };

export const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, "").replace(/^the/, "");

/** The best match, and whether it's sure: the same name, and a year at most one apart. Festivals and cinemas often differ by a year. */
export function bestMatch<T extends Found>(name: string, year: number | null, found: T[]): { hit: T; sure: boolean } | null {
  const want = plain(name);
  const scored = found.map((f, i) => {
    const y = Number(f.release_date?.slice(0, 4)) || null;
    const same = want !== "" && (plain(f.title ?? "") === want || plain(f.original_title ?? "") === want);
    const gap = year && y ? Math.abs(year - y) : null;
    return { f, same, near: gap !== null && gap <= 1, score: (same ? 100 : 0) + (gap === 0 ? 50 : gap === 1 ? 30 : gap === null ? 0 : -20) - i };
  }).sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (!top || (!top.same && !top.near)) return null;
  return { hit: top.f, sure: top.same && top.near };
}
