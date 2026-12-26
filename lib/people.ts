import "server-only";
import { cache } from "react";
import type { MediaType } from "./filters";
import type { StaffComplaint } from "./complaints";
import type { RoomStatus } from "./rooms";
import { getViewer, userClient } from "./supabase";

export type Notices = { unread: number; banned: boolean; banned_until: string | null };
export type Penalty = {
  kind: "strike" | "ban" | "review" | "list"; id: number; rule: string | null; note: string; evidence: string | null; number: number | null; ends_at: string | null;
  over: boolean; undone: boolean; created_at: string; appeal: "open" | "upheld" | "overturned" | null; reply: string | null;
};
export type Appeal = { id: number; username: string; kind: Penalty["kind"]; rule: string | null; note: string | null; evidence: string | null; body: string; created_at: string; judge: string | null; can_decide: boolean };
export type Overview = {
  reviews: number; messages: number; lists: number; appeals: number; replies: number; oldest: string | null; members: number; new_members: number; active: number; messages_week: number; reviews_week: number;
  rooms_open: number; rooms_gathering: number; opened_by_asks: number; opened_by_staff: number; bans: number; invite_only: boolean; rooms_enabled: boolean;
};
export type Role = "member" | "moderator" | "admin" | "superadmin";
export type Found = { username: string; role: Role; created_at: string; strikes: number; banned: boolean };
type Written = { id: number; body: string; status: "visible" | "held" | "removed"; created_at: string };
export type Person = {
  username: string; role: Role; created_at: string; live_strikes: number; invite: string | null; muted_until: string | null;
  strikes: { id: number; rule: string; note: string; evidence: string | null; number: number; created_at: string; withdrawn: boolean; by: string }[];
  bans: { id: number; reason: string; starts_at: string; ends_at: string | null; active: boolean; lifted: boolean; by: string | null; from_strike: boolean }[];
  messages: (Written & { room_id: number })[]; reviews: (Written & { title: string })[];
};
export type LogRow = { id: number; at: string; actor: string; action: "insert" | "update" | "delete"; target_table: string; person: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
export type Problem = { id: number; place: string; words: string; browser: boolean; first_at: string; last_at: string; times: number };
export type Invite = { id: number; code: string; note: string; uses: number; max_uses: number; expires_at: string; works: boolean };
export type Featured = { media_type: MediaType; tmdb_id: number; title: string; poster_path: string | null; room_id: number | null; state: RoomStatus | null; asks: number; needed: number | null };

async function call<T>(name: string, args?: object): Promise<T> {
  const { data, error } = await (await userClient()).rpc(name, args);
  if (error) throw error;
  return data as T;
}
export const isStaff = (role?: string) => !!role && role !== "member";
export const isAdmin = (role?: string) => role === "admin" || role === "superadmin";

export const notices = cache(async (): Promise<Notices | null> => ((await getViewer()) ? (await call<Notices[]>("my_notices"))[0] : null));
export const standing = () => call<Penalty[]>("my_standing");
export const modWaiting = () => call<number>("mod_waiting");
export const overview = async () => (await call<Overview[]>("mod_overview"))[0];
export const appeals = () => call<Appeal[]>("mod_appeals");
export const findPeople = (query: string) => call<Found[]>("find_people", { p_query: query });
export const person = (username: string) => call<Person | null>("person_card", { p_username: username });
export const pastNames = (username: string) => call<string[]>("past_names", { p_username: username });
export const myAccount = async () => (await call<{ created_at: string; rename_from: string | null; new_email: string | null }[]>("my_account"))[0];
export const modLog = (before: number | null) => call<LogRow[]>("mod_log", { p_before: before });
export const problems = () => call<Problem[]>("list_problems");
export const complaints = (answered: boolean) => call<StaffComplaint[]>("list_complaints", { p_answered: answered });
export const invites = () => call<Invite[]>("list_invites");
export const inviteRequired = () => call<boolean>("invite_required");
export const featured = () => call<Featured[]>("featured");
