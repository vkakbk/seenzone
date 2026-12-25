import "server-only";
import { cache } from "react";
import type { MediaType } from "./filters";
import { getViewer, userClient } from "./supabase";
import { getPerson, TmdbError } from "./tmdb";

export type Coming = { type: MediaType; id: number; name: string; poster: string | null; date: string | null };
export type Star = { id: number; name: string; photo: string | null; coming: Coming[] };
export type StarNow = { id: number; gone: true } | { id: number; name: string; photo: string | null; works: Coming[] };

/** What the database needs to know: anything still to come, and anything out in the last month. */
export async function starNow(id: number): Promise<StarNow> {
  try {
    const p = await getPerson(id, true), since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    return { id: p.id, name: p.name, photo: p.photo, works: p.real.filter((w) => !w.date || w.date >= since).slice(0, 80).map((w) => ({ type: w.type, id: w.id, name: w.name, poster: w.poster, date: w.date || null })) };
  } catch (error) {
    if (error instanceof TmdbError && error.kind === "missing") return { id, gone: true };
    throw error;
  }
}

export const myStars = cache(async (): Promise<Star[]> => {
  const { data, error } = await (await userClient()).rpc("my_stars");
  if (error) throw error;
  return data as Star[];
});
export async function followsStar(id: number): Promise<boolean> {
  if (!(await getViewer())) return false;
  const { data, error } = await (await userClient()).rpc("follows_star", { p_id: id });
  if (error) throw error;
  return data as boolean;
}
