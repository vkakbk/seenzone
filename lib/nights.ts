import "server-only";
import type { MediaType } from "./filters";
import type { Place, RoomStatus } from "./rooms";
import { userClient } from "./supabase";

export type Night = Place & { id: number; room_id: number; poster_path: string | null; starts_at: string; state: RoomStatus; going: number; needed: number; coming: boolean; planner: boolean; seen: boolean };

/** Room nights coming up or on now: all of them, one title's, or one room's. */
export async function nights(of: { type: MediaType; id: number; season: number | null } | { room: number } | null = null): Promise<Night[]> {
  const args = !of ? {} : "room" in of ? { p_room: of.room } : { p_type: of.type, p_tmdb_id: of.id, p_season: of.season };
  const { data, error } = await (await userClient()).rpc("list_nights", args);
  if (error) throw error;
  return data as Night[];
}
