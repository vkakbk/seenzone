import "server-only";
import type { MediaType } from "./filters";
import { getViewer, userClient } from "./supabase";

export type Stand = { following: boolean; follows_me: boolean; blocked: boolean };
export type Follow = { username: string; colour: number; picture: string | null; at: string };
export type FeedItem = {
  kind: "review" | "favourite" | "list"; at: string; username: string; colour: number; picture: string | null;
  media_type: MediaType; tmdb_id: number; title: string; poster_path: string | null; year: number | null;
  season: number | null; body: string | null; spoiler: boolean; rating: number | null; list_id: number | null; items: number;
};

async function call<T>(name: string, args?: object): Promise<T> {
  const { data, error } = await (await userClient()).rpc(name, args);
  if (error) throw error;
  return data as T;
}
export const howWeStand = async (username: string): Promise<Stand | null> => ((await getViewer()) ? (await call<Stand[]>("how_we_stand", { p_username: username }))[0] ?? null : null);
export const myPeople = (followers: boolean) => call<Follow[]>("my_people", { p_followers: followers });
export const myFeed = async (limit: number, offset: number): Promise<FeedItem[]> => ((await getViewer()) ? call<FeedItem[]>("my_feed", { p_limit: limit, p_offset: offset }) : []);
