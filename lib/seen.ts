import "server-only";
import type { MediaType } from "./filters";
import type { ListView } from "./my-list";
import { getViewer, userClient } from "./supabase";

/** How much of each listed title the viewer has seen, keyed "movie:12". */
export async function seenAmong(items: { type: MediaType; id: number }[]): Promise<Map<string, number>> {
  const found = new Map<string, number>();
  if (!items.length || !(await getViewer())) return found;
  const db = await userClient();
  await Promise.all((["movie", "tv"] as const).map(async (type) => {
    const ids = items.filter((i) => i.type === type).map((i) => i.id);
    if (!ids.length) return;
    const { data, error } = await db.rpc("seen_among", { p_type: type, p_ids: ids });
    if (error) throw error;
    for (const row of data as { tmdb_id: number; items: number }[]) found.set(`${type}:${row.tmdb_id}`, row.items);
  }));
  return found;
}

export async function seenEpisodes(tmdbId: number, season: number): Promise<number[]> {
  if (!(await getViewer())) return [];
  const db = await userClient();
  const { data, error } = await db.from("seen").select("episode_number, titles!inner(tmdb_id)")
    .eq("media_type", "tv").eq("season_number", season).eq("titles.tmdb_id", tmdbId);
  if (error) throw error;
  return data.map((r) => r.episode_number as number);
}

export type SeenItem = { media_type: MediaType; tmdb_id: number; name: string; poster_path: string | null; year: number | null; items: number; last_watched: string | null; rating: number | null; total: number };

export async function mySeen(limit: number, offset: number, view: ListView): Promise<SeenItem[]> {
  const db = await userClient();
  const { data, error } = await db.rpc("my_seen", { p_limit: limit, p_offset: offset, p_sort: view.sort, p_search: view.q || null, p_type: view.type ?? null });
  if (error) throw error;
  return data as SeenItem[];
}
