import "server-only";
import { cache } from "react";
import type { MediaType } from "./filters";
import type { Showing } from "./showing";
import { getViewer, userClient } from "./supabase";

export type RoomStatus = "gathering" | "open" | "quiet" | "locked" | "closed";
export type RoomState = { room_id: number; episode_number: number | null; state: RoomStatus; asks: number; needed: number; asked: boolean };
export type Place = { media_type: MediaType; tmdb_id: number; title: string; season_number: number | null; episode_number: number | null };
export type RoomInfo = Place & { id: number; state: RoomStatus; slow_seconds: number; can_read: boolean; muted_until: string | null; blocked: string[]; people_here: number; seen: boolean; last_read: number | null; unread: number; showing: Showing | null };
export type Message = { id: number; username: string; staff: boolean; body: string; held?: boolean; mine?: boolean; created_at: string;
  reply_to?: number | null; reply_name?: string | null; reply_body?: string | null; reactions?: Record<string, number>; my_reactions?: string[];
  edited?: boolean; minute?: number | null; poll?: string[] | null; votes?: number[] | null; my_vote?: number | null;
};
export type OpenRoom = Place & { id: number; poster_path: string | null; last_message: string | null; people_today: number; messages_today: number };
export type BeenRoom = Place & { id: number; poster_path: string | null; unread: number; last_message: string | null };
export type MyRoom = Place & { id: number; poster_path: string | null; state: RoomStatus; asks: number; needed: number; asked: boolean; people_today: number };
export type Highlight = { id: number; room_id: number; episode_number: number | null; username: string; body: string; created_at: string; reactions: Record<string, number>; mine: boolean; seen: boolean };
export type FilmRoom = { tmdb_id: number; room_id: number; state: RoomStatus; asks: number };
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
    asksNeeded(),
    call<RoomState[]>("room_states", { p_type: type, p_tmdb_id: id, p_season: season }),
  ]);
  return needed === null ? null : { needed, rooms };
}
export const roomInfo = async (id: number) => (await call<RoomInfo[]>("room_info", { p_room: id }))[0] ?? null;
export const messages = (id: number) => call<Message[]>("list_messages", { p_room: id, p_before: null });
export const openRooms = () => call<OpenRoom[]>("open_rooms");
export const filmRooms = (ids: number[]) => call<FilmRoom[]>("film_rooms", { p_ids: ids });
export const asksNeeded = () => call<number | null>("asks_needed");
export const myAsks = cache(async () => ((await getViewer()) ? call<Ask[]>("my_asks") : []));
/** Rooms for things you've seen: open, or on their way. */
export const myRooms = async () => ((await getViewer()) ? call<MyRoom[]>("my_rooms") : []);
/** Open rooms they've been in, the ones with something new first. */
export const roomsBeen = async () => ((await getViewer()) ? call<BeenRoom[]>("rooms_been") : []);
/** Rooms watching something together, by room number. */
export const showingsOn = async () => new Map((await call<{ room_id: number; people: number; clock: number }[]>("showings_on")).map((s) => [s.room_id, s]));
export const highlights = async (type: MediaType, id: number, season: number | null) => ((await getViewer()) ? call<Highlight[]>("room_highlights", { p_type: type, p_tmdb_id: id, p_season: season }) : []);
export const myBlocks = async () => ((await getViewer()) ? call<{ username: string }[]>("my_blocks") : []);
export const modMessages = () => call<ModMessage[]>("mod_messages");
export const modRooms = () => call<ModRoom[]>("mod_rooms");
