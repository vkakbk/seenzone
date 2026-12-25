import "server-only";
import type { MediaType } from "./filters";
import { getViewer, userClient } from "./supabase";

export type Dates = { items: number; undated: number; from: string | null; to: string | null; again: string[] };
/** When the viewer watched a film, or the episodes they've marked in one season. */
export async function myDates(type: MediaType, id: number, season: number | null): Promise<Dates | null> {
  if (!(await getViewer())) return null;
  const { data, error } = await (await userClient()).rpc("my_dates", { p_type: type, p_tmdb_id: id, p_season: season });
  if (error) throw error;
  return (data as Dates).items ? (data as Dates) : null;
}

export type DiaryRow = { day: string; type: MediaType; id: number; name: string; poster: string | null; year: number | null; season: number | null; episodes: number[] | null; again: boolean; rating: number | null };
export async function myDiary(month: string): Promise<{ first: string | null; undated: number; rows: DiaryRow[] }> {
  const { data, error } = await (await userClient()).rpc("my_diary", { p_month: `${month}-01` });
  if (error) throw error;
  return data as { first: string | null; undated: number; rows: DiaryRow[] };
}
