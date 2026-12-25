// Which episode comes next, and what's coming up. No fetching here, so it can be tested on its own.
import { isOut } from "./filters.ts";

export type Spot = { season: number; episode: number };
export type Ep = { number: number; name: string; airDate: string | null };

/** The first episode after the furthest one seen. Goes by the numbers TMDB lists, because some shows don't restart at 1 each season. */
export async function nextAfter(at: Spot, seasons: number[], episodes: (season: number) => Promise<Ep[]>): Promise<(Spot & Omit<Ep, "number">) | null> {
  for (const season of seasons.filter((s) => s > 0 && s >= at.season).sort((a, b) => a - b)) {
    const next = (await episodes(season)).filter((e) => season > at.season || e.number > at.episode).sort((a, b) => a.number - b.number)[0];
    if (next) return { season, episode: next.number, name: next.name, airDate: next.airDate };
  }
  return null;
}

/** "Out now" covers the last two weeks. Null when it's older than that. */
export function whenOut(date: string | null, now: Date): "soon" | "now" | "unknown" | null {
  if (!date) return "unknown";
  if (!isOut(date, now)) return "soon";
  return Date.parse(date) > now.getTime() - 14 * 86_400_000 ? "now" : null;
}

/** Runs a few at a time, so a long list doesn't hit TMDB all at once. */
export async function fewAtATime<T, R>(list: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (at < list.length) { const i = at++; out[i] = await work(list[i]); }
  }));
  return out;
}
