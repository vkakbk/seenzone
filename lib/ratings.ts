import "server-only";
import type { MediaType } from "./filters";
import { userClient } from "./supabase";

export type TitleScore = { score: number | null; people: number; needed: number; mine: number | null };

/** Seenzone's own score. With no season, a show's score covers all of them. */
export async function titleScore(type: MediaType, id: number, season: number | null): Promise<TitleScore> {
  const { data, error } = await (await userClient()).rpc("title_score", { p_type: type, p_tmdb_id: id, p_season: season });
  if (error) throw error;
  return (data as TitleScore[])[0];
}
