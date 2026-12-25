import "server-only";
import type { MediaType } from "./filters";
import { getViewer, userClient } from "./supabase";

export type RoomStatus = "gathering" | "open" | "quiet" | "locked" | "closed";
export type RoomState = { room_id: number; episode_number: number | null; state: RoomStatus; asks: number; needed: number; asked: boolean };
export type Place = { media_type: MediaType; tmdb_id: number; title: string; season_number: number | null; episode_number: number | null };
export type RoomInfo = Place & { id: number; state: RoomStatus; slow_seconds: number; can_read: boolean; muted_until: string | null; blocked: string[] };
export type Message = { id: number; username: string; staff: boolean; body: string; held?: boolean; mine?: boolean; created_at: string };
export type OpenRoom = Place & { id: number; poster_path: string | null; last_message: string | null };
export type Ask = Place & { id: number; state: RoomStatus; asks: number; needed: number; is_news: boolean };
export type ModMessage = {
  id: number; room_id: number; title: string; season_number: number | null; episode_number: number | null; author: string; body: string;
  status: "visible" | "held"; hold_reason: string | null; reasons: string[]; created_at: string;
};
export type ModRoom = { id: number | null; title: string; season_number: number | null; episode_number: number | null; state: RoomStatus; slow_seconds: number; rooms_enabled: boolean };

async function call<T>(name: string, args?: object): Promise<T> {
  const { data, error } = await (await userClient()).rpc(name, args);
  if (error) throw error;
  return data as T;
}

/** The rooms of a film or a season. Null when rooms are switched off. */
export async function roomStates(type: MediaType, id: number, season: number | null): Promise<{ needed: number; rooms: RoomState[] } | null> {
  const [needed, rooms] = await Promise.all([
    call<number | null>("asks_needed"),
    call<RoomState[]>("room_states", { p_type: type, p_tmdb_id: id, p_season: season }),
  ]);
  return needed === null ? null : { needed, rooms };
}
export const roomInfo = async (id: number) => (await call<RoomInfo[]>("room_info", { p_room: id }))[0] ?? null;
export const messages = (id: number) => call<Message[]>("list_messages", { p_room: id, p_before: null });
export const openRooms = () => call<OpenRoom[]>("open_rooms");
export const myAsks = async () => ((await getViewer()) ? call<Ask[]>("my_asks") : []);
export const myBlocks = async () => ((await getViewer()) ? call<{ username: string }[]>("my_blocks") : []);
export const modMessages = () => call<ModMessage[]>("mod_messages");
export const modRooms = () => call<ModRoom[]>("mod_rooms");
