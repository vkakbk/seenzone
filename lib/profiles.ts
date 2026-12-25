import "server-only";
import { cache } from "react";
import type { MediaType } from "./filters";
import { parseList, type ListView } from "./my-list";
import { getViewer, userClient } from "./supabase";
import type { Card } from "./tmdb";

type Row = { media_type: MediaType; tmdb_id: number; name: string; poster_path: string | null; year: number | null; rating?: number | null };
export type Profile = {
  username: string; colour: number; picture: string | null; joined: string; staff: boolean; mine: boolean; shows_seen: boolean; reviews: number;
  favourites: { type: MediaType; id: number; name: string; poster: string | null; year: number | null }[];
  stats: { films: number; shows: number; episodes: number; films_this_year: number; average: number | null } | null;
};
export type ProfileReview = {
  id: number; media_type: MediaType; tmdb_id: number; title: string; poster_path: string | null; season_number: number | null; body: string; spoiler: boolean;
  created_at: string; edited: boolean; rating: number | null; total: number;
};

async function call<T>(name: string, args?: object): Promise<T> {
  const { data, error } = await (await userClient()).rpc(name, args);
  if (error) throw error;
  return data as T;
}
const toCard = (r: Row): Card => ({ type: r.media_type, id: r.tmdb_id, name: r.name, poster: r.poster_path, backdrop: null, year: r.year, rating: r.rating ?? null });

export const profile = (username: string) => call<Profile | null>("public_profile", { p_username: username });
export const profileReviews = (username: string, limit: number, offset: number) => call<ProfileReview[]>("profile_reviews", { p_username: username, p_limit: limit, p_offset: offset });
export const profileSeen = async (username: string, limit: number, offset: number) => (await call<Row[]>("profile_seen", { p_username: username, p_limit: limit, p_offset: offset })).map(toCard);
export const isFavourite = async (type: MediaType, id: number) => !!(await getViewer()) && call<boolean>("is_favourite", { p_type: type, p_tmdb_id: id });

/** Everything on your "want to watch" list, keyed "movie:12". Null when nobody is signed in. */
export const myWants = cache(async (): Promise<Set<string> | null> =>
  (await getViewer()) ? new Set(await call<string[]>("my_wants")) : null);
export async function myWantList(limit: number, offset: number, view: ListView = parseList({}, "want")): Promise<{ cards: Card[]; total: number }> {
  const rows = await call<(Row & { total: number })[]>("my_want_list", { p_limit: limit, p_offset: offset, p_sort: view.sort, p_search: view.q || null, p_type: view.type ?? null });
  return { cards: rows.map(toCard), total: rows[0]?.total ?? 0 };
}
