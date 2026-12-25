import "server-only";
import { io } from "next/cache";
import { cache } from "react";
import { isOut, type MediaType } from "./filters";
import { myWantList } from "./profiles";
import { fewAtATime, nextAfter, whenOut, type Spot } from "./schedule";
import { getViewer, userClient } from "./supabase";
import { getSeason, getTitle, type Card } from "./tmdb";

type Show = { tmdb_id: number; name: string; poster_path: string | null; season: number; episode: number; last_seen: string; stopped: boolean };
export type NextUp = Spot & { id: number; show: string; poster: string | null; name: string };
export type Coming = { key: string; type: MediaType; id: number; name: string; poster: string | null; detail: string | null; date: string | null; out: boolean };

const myShows = cache(async (limit: number): Promise<Show[]> => {
  if (!(await getViewer())) return [];
  const { data, error } = await (await userClient()).rpc("my_shows", { p_limit: limit });
  if (error) throw error;
  return data as Show[];
});

async function look(s: Show) {
  try {
    const { seasons } = await getTitle("tv", s.tmdb_id);
    return { s, next: await nextAfter(s, seasons.map((x) => x.number), (n) => getSeason(s.tmdb_id, n)) };
  } catch {
    return { s, next: null }; // TMDB hiccup, or the show has gone. The others still work.
  }
}

/** Episodes ready to watch, the show you watched last first. */
export async function upNext(limit: number): Promise<{ ready: NextUp[]; waiting: Coming[]; stopped: { id: number; name: string }[] }> {
  const shows = await myShows(limit);
  await io();
  const now = new Date();
  const found = await fewAtATime(shows.filter((s) => !s.stopped), 6, look);
  const ready: NextUp[] = [], waiting: Coming[] = [];
  for (const { s, next } of found) {
    if (!next) continue;
    if (isOut(next.airDate, now)) ready.push({ ...next, id: s.tmdb_id, show: s.name, poster: s.poster_path });
    else waiting.push({ key: `tv:${s.tmdb_id}`, type: "tv", id: s.tmdb_id, name: s.name, poster: s.poster_path, detail: `Season ${next.season}, episode ${next.episode}`, date: next.airDate, out: false });
  }
  return { ready, waiting, stopped: shows.filter((s) => s.stopped).map((s) => ({ id: s.tmdb_id, name: s.name })) };
}

/** Things on the want list that just came out or have a date. */
export async function comingUp(): Promise<Coming[]> {
  const { cards: wants } = await myWantList(100, 0);
  await io();
  const now = new Date();
  // Only recent or undated titles can still be on their way.
  const near = wants.filter((w) => !w.year || w.year >= now.getUTCFullYear() - 1).slice(0, 40);
  const found = await fewAtATime(near, 6, async (w: Card): Promise<Coming | null> => {
    const t = await getTitle(w.type, w.id).catch(() => null);
    const when = t && whenOut(t.released, now);
    return t && when ? { key: `${w.type}:${w.id}`, type: w.type, id: w.id, name: t.name, poster: t.poster, detail: null, date: t.released, out: when === "now" } : null;
  });
  return found.filter((x) => x !== null);
}

/** Out now first, then by date, and the ones without a date last. */
export const byDate = (a: Coming, b: Coming) => Number(b.out) - Number(a.out) || (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.name.localeCompare(b.name);
