// Adds up a year of films and shows.
import type { MediaType } from "./filters";

export type YearRow = {
  type: MediaType; id: number; name: string; poster: string | null; year: number | null; month: number; times: number; again?: number; first: string;
  minutes: number | null; kinds: string[]; makers: string[]; known: boolean; rating: number | null;
};
export type Tally = { name: string; count: number };
export type Best = Titled & { rating: number | null };
export type Titled = { type: MediaType; id: number; name: string; poster: string | null; year: number | null };
export type Year = {
  films: number; shows: number; again: number; episodes: number; minutes: number; months: { films: number; episodes: number }[];
  kinds: Tally[]; makers: Tally[]; best: Best[]; average: number | null; longest: (Titled & { minutes: number }) | null; first: Titled | null; last: Titled | null;
};

const top = (counts: Map<string, number>, limit: number, atLeast = 1): Tally[] =>
  [...counts].map(([name, count]) => ({ name, count })).filter((t) => t.count >= atLeast).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en")).slice(0, limit);

export function addUp(rows: YearRow[]): Year {
  const months = Array.from({ length: 12 }, () => ({ films: 0, episodes: 0 }));
  const titles = new Map<string, YearRow>(), kinds = new Map<string, number>(), makers = new Map<string, number>();
  let minutes = 0;
  for (const r of rows) {
    months[r.month - 1][r.type === "movie" ? "films" : "episodes"] += r.times;
    minutes += (r.minutes ?? 0) * r.times;
    const key = `${r.type}:${r.id}`;
    if (titles.has(key)) continue; // a show watched over several months counts once below
    titles.set(key, r);
    for (const k of r.kinds) kinds.set(k, (kinds.get(k) ?? 0) + 1);
    if (r.type === "movie") for (const m of new Set(r.makers)) makers.set(m, (makers.get(m) ?? 0) + 1);
  }
  const all = [...titles.values()], films = all.filter((t) => t.type === "movie").sort((a, b) => a.first.localeCompare(b.first));
  const rated = all.filter((t) => t.rating !== null);
  return {
    films: films.length, shows: all.length - films.length, again: rows.reduce((n, r) => n + (r.type === "movie" ? r.again ?? 0 : 0), 0), episodes: months.reduce((n, m) => n + m.episodes, 0), minutes, months,
    kinds: top(kinds, 5),
    // Seeing one film by someone doesn't make them a favourite.
    makers: top(makers, 3, 2),
    best: [...rated].sort((a, b) => b.rating! - a.rating! || a.first.localeCompare(b.first)).slice(0, 5),
    average: rated.length ? Math.round((rated.reduce((n, t) => n + t.rating!, 0) / rated.length) * 10) / 10 : null,
    longest: films.reduce<YearRow | null>((best, t) => ((t.minutes ?? 0) > (best?.minutes ?? 0) ? t : best), null) as Year["longest"],
    first: films[0] ?? null, last: films.at(-1) ?? null,
  };
}

export const hours = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : `${Math.round(minutes / 60).toLocaleString("en")} ${Math.round(minutes / 60) === 1 ? "hour" : "hours"}`);
