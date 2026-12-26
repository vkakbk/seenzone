"use server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { refresh } from "next/cache";
import type { Row } from "@/lib/import-file";
import { isOut, type MediaType } from "@/lib/filters";
import { isDay } from "@/lib/dates";
import { env } from "@/lib/env";
import { fewAtATime } from "@/lib/schedule";
import { adminClient, getViewer } from "@/lib/supabase";
import { findFilm, findImdb, getTitle, TmdbError } from "@/lib/tmdb";
import { report } from "@/lib/report";

type Title = { type: MediaType; id: number; name: string; poster: string | null; year: number | null; season: number | null; episode: number | null; out: boolean };
/** What a row turned out to be. The seal shows it came from us, so the save step needn't ask TMDB all over again. */
export type Match = { key: string; title: Title; sure: boolean; seal: string } | { key: string; title: null; down?: boolean };
export type Pick = { title: Title; seal: string; want: boolean; rating: number | null; date: string | null; again?: string[] };
export type Added = { seen: number; rated: number; wanted: number };

const SIGN_IN = "Your sign-in has expired. Sign in again to carry on.";
const ERRORS: Record<string, string> = { blocked: "You can't do that while you're banned.", too_fast: "That's a lot of titles at once. Wait an hour, then carry on." };

const seal = (user: string, t: Title) => createHmac("sha256", env("SUPABASE_SECRET_KEY"))
  .update(JSON.stringify(["import", user, t.type, t.id, t.name, t.poster, t.year, t.season, t.episode, t.out])).digest("base64url");
const genuine = (user: string, t: Title, given: string) => {
  const a = Buffer.from(seal(user, t)), b = Buffer.from(String(given));
  return a.length === b.length && timingSafeEqual(a, b);
};

async function match(user: string, row: Row): Promise<Match> {
  const none = { key: row.key, title: null };
  try {
    let title: Title, sure = true;
    if (row.imdb) {
      const hit = await findImdb(row.imdb);
      if (!hit) return none;
      if (hit.kind === "episode") {
        const show = await getTitle("tv", hit.show);
        title = { type: "tv", id: show.id, name: show.name, poster: show.poster, year: show.year, season: hit.season, episode: hit.episode, out: isOut(hit.airDate, new Date()) };
      } else title = { type: hit.card.type, id: hit.card.id, name: hit.card.name, poster: hit.card.poster, year: hit.card.year, season: null, episode: null, out: isOut(hit.released, new Date()) };
    } else {
      const hit = await findFilm(row.name, row.year);
      if (!hit) return none;
      sure = hit.sure;
      title = { type: "movie", id: hit.card.id, name: hit.card.name, poster: hit.card.poster, year: hit.card.year, season: null, episode: null, out: isOut(hit.released, new Date()) };
    }
    return { key: row.key, title, sure, seal: seal(user, title) };
  } catch (error) {
    return { ...none, down: !(error instanceof TmdbError && error.kind === "missing") };
  }
}

const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

export async function matchTitles(rows: Row[]): Promise<{ error?: string; matches?: Match[] }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!Array.isArray(rows) || rows.length > 25 || !rows.every((r) => r && text(r.key, 600) && text(r.name, 500) && (r.imdb === null || /^tt\d{5,10}$/.test(r.imdb)) && (r.year === null || Number.isInteger(r.year)))) return { error: "That file couldn't be read." };
  const { error } = await adminClient().rpc("may_import", { p_user: viewer.id });
  if (error) return { error: ERRORS[error.message] ?? "That didn't work. Try again." };
  return { matches: await fewAtATime(rows, 8, (r) => match(viewer.id, r)) };
}

export async function saveTitles(picks: Pick[], last: boolean): Promise<{ error?: string; added?: Added }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!Array.isArray(picks) || picks.length > 100) return { error: "That file couldn't be read." };
  const items = picks.filter((p) => p?.title && genuine(viewer.id, p.title, p.seal)).filter((p) => p.want || (p.title.out && (p.title.type === "movie" || p.title.episode !== null))).map((p) => ({
    type: p.title.type, id: p.title.id, name: p.title.name, poster: p.title.poster, year: p.title.year, want: p.want === true,
    season: p.want ? null : p.title.season, episode: p.want ? null : p.title.episode,
    rating: Number.isInteger(p.rating) ? p.rating : null, seen_on: isDay(p.date) ? p.date : null,
    again: Array.isArray(p.again) ? p.again.slice(0, 100).filter(isDay) : null,
  }));
  const { data, error } = await adminClient().rpc("import_titles", { p_user: viewer.id, p_items: items }).single();
  if (error) {
    if (!ERRORS[error.message]) report("import_titles failed", error);
    return { error: ERRORS[error.message] ?? "That didn't save. Try again." };
  }
  if (last === true) refresh();
  return { added: data as Added };
}
