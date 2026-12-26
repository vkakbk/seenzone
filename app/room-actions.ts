"use server";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { browseOnly, env } from "@/lib/env";
import type { MediaType } from "@/lib/filters";
import { chatOrigin } from "@/lib/policy";
import { roomInfo } from "@/lib/rooms";
import type { Showing } from "@/lib/showing";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { getSeason, getTitle } from "@/lib/tmdb";
import { clean } from "@/lib/clean";
import { withoutMarks } from "@/lib/spoilers";
import { holdReason } from "@/lib/word-filter";
import { report } from "@/lib/report";

export type Spot = { type: MediaType; id: number; season: number | null; episode: number | null };
type Result = { error?: string };

const MESSAGES: Record<string, string> = {
  blocked: "Your account can't do that right now.",
  not_seen: "Mark it as seen first, then ask.",
  too_fast: "You're going a bit fast. Wait a moment and try again.",
  room_closed: "This room isn't taking messages right now.",
  muted: "A moderator has muted you for now. You can still read.",
  no_links_yet: "New accounts can't post links for the first day.",
  not_seen_poll: "Polls are for people who've seen it. Mark it as seen first.",
  bad_poll: "A poll needs a question and 2 to 4 different choices.",
  edit_over: "You can only fix a message for 15 minutes. You can still delete it.",
  poll_over: "That poll has closed.",
  reply_gone: "The message you're replying to has gone. Send it without the reply?",
  showing_on: "Somebody has already started one here. Join that one.",
  slow_mode: "Slow mode is on. Wait a few seconds between messages.",
  own_message: "You can't do that to your own message.",
  staff_target: "You can't mute a moderator.",
  not_found: "That isn't there any more. Refresh the page.",
};
/** Marks that hide a spoiler can't be used to split up a word. */
const hold = (text: string) => holdReason(withoutMarks(text)) ?? holdReason(text);
const FAILED = "That didn't work. Try again.";
const SIGN_IN = "Your sign-in has expired. Sign in again to do that.";

function explain(error: { message: string }, where: string): Result {
  if (MESSAGES[error.message]) return { error: MESSAGES[error.message] };
  report(`${where} failed`, error);
  return { error: FAILED };
}
const whole = (v: unknown, min: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min && v < 2 ** 53;
const small = (v: unknown, min: number): v is number => whole(v, min) && v < 2 ** 31;
const validSpot = (s: Spot) => !!s && small(s.id, 1)
  && (s.type === "movie" ? s.season === null && s.episode === null : s.type === "tv" && small(s.season, 0) && small(s.episode, 0));
const spotArgs = (s: Spot) => ({ p_type: s.type, p_tmdb_id: s.id, p_season: s.season, p_episode: s.episode });

/** Runs as the signed-in person: the database checks who they are and what they may do. */
async function asViewer(name: string, args: object): Promise<Result & { data?: unknown }> {
  const { data, error } = await (await userClient()).rpc(name, args);
  return error ? explain(error, name) : { data };
}

export async function askForRoom(spot: Spot): Promise<Result> {
  if (!validSpot(spot)) return { error: FAILED };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const { error } = await adminClient().rpc("ask_for_room", { p_user: viewer.id, ...spotArgs(spot) });
  if (error) return explain(error, "ask_for_room");
  refresh();
  return {};
}

export async function openRoom(spot: Spot): Promise<Result & { room?: number }> {
  if (!validSpot(spot)) return { error: FAILED };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (viewer.role !== "superadmin") return { error: MESSAGES.blocked };
  try {
    // Nobody may have marked this title yet, so it might not be in our database.
    const title = await getTitle(spot.type, spot.id);
    if (spot.type === "tv" && !(await getSeason(spot.id, spot.season!)).some((e) => e.number === spot.episode)) return { error: MESSAGES.not_found };
    const { error } = await adminClient().rpc("ensure_title", { p_type: spot.type, p_tmdb_id: spot.id, p_name: title.name, p_poster: title.poster, p_year: title.year });
    if (error) throw error;
  } catch (e) {
    report("openRoom failed", e);
    return { error: FAILED };
  }
  const { data, error } = await asViewer("open_room", spotArgs(spot));
  return error ? { error } : { room: data as number };
}

export async function acceptWarning(room: number): Promise<Result> {
  if (!whole(room, 1)) return { error: FAILED };
  const { error } = await asViewer("accept_warning", { p_room: room });
  if (error) return { error };
  refresh();
  return {};
}

export async function postMessage(room: number, body: string, replyTo: number | null = null, poll: string[] | null = null): Promise<Result & { id?: number; held?: boolean; created_at?: string; minute?: number | null }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const text = clean(body);
  if (replyTo !== null && !whole(replyTo, 1)) return { error: FAILED };
  if (!whole(room, 1) || !text) return { error: "Write something first." };
  if (poll !== null) {
    if (!Array.isArray(poll) || poll.length > 4) return { error: MESSAGES.bad_poll };
    poll = poll.map((c) => clean(c).replace(/\s+/g, " ")).filter(Boolean);
    if (poll.length < 2 || poll.some((c) => c.length > 80) || text.length > 200) return { error: MESSAGES.bad_poll };
  }
  if (text.length > 500) return { error: "That's over 500 characters. Split it in two." };
  const { data, error } = await adminClient().rpc("post_message", { p_user: viewer.id, p_room: room, p_body: text, p_hold_reason: hold([text, ...(poll ?? [])].join("\n")), p_reply_to: replyTo, p_poll: poll }).single();
  return error ? explain(error, "post_message") : (data as { id: number; held: boolean; created_at: string; minute: number | null });
}

/** Fixes your own message. The word filter looks at it again. */
export async function editMessage(message: number, body: string): Promise<Result & { body?: string; held?: boolean }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const text = clean(body);
  if (!whole(message, 1) || !text) return { error: "Write something first." };
  if (text.length > 500) return { error: "That's over 500 characters. Make it shorter." };
  const { data, error } = await adminClient().rpc("edit_message", { p_user: viewer.id, p_message: message, p_body: text, p_hold_reason: hold(text) }).single();
  return error ? explain(error, "edit_message") : (data as { body: string; held: boolean });
}

export async function deleteMessage(message: number): Promise<Result> {
  if (!whole(message, 1)) return { error: FAILED };
  const { error } = await asViewer("delete_message", { p_message: message });
  return { error };
}

export async function react(message: number, emoji: string, on: boolean): Promise<Result & { reactions?: Record<string, number> }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(message, 1)) return { error: FAILED };
  const { data, error } = await adminClient().rpc("react", { p_user: viewer.id, p_message: message, p_emoji: String(emoji), p_on: on === true });
  return error ? explain(error, "react") : { reactions: data as Record<string, number> };
}

type ShowingResult = Result & { showing?: Showing | null };
/** Starts a countdown for everyone in the room. The length comes from TMDB, and it works without one. */
export async function startShowing(room: number, wait: number): Promise<ShowingResult> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(room, 1) || !small(wait, 1)) return { error: FAILED };
  const r = await roomInfo(room).catch(() => null);
  if (!r?.can_read) return { error: MESSAGES.not_found };
  const length = await (r.media_type === "movie" ? getTitle("movie", r.tmdb_id).then((t) => t.runtime)
    : getSeason(r.tmdb_id, r.season_number!).then((list) => list.find((e) => e.number === r.episode_number)?.runtime)).catch(() => null);
  const { data, error } = await adminClient().rpc("start_showing", { p_user: viewer.id, p_room: room, p_wait: wait, p_minutes: length && length <= 1200 ? length : null });
  return error ? explain(error, "start_showing") : { showing: { ...(data as Showing), joined: true } };
}
export async function joinShowing(showing: number, on: boolean): Promise<ShowingResult> {
  if (!whole(showing, 1)) return { error: FAILED };
  const { data, error } = await asViewer("join_showing", { p_showing: showing, p_on: on === true });
  return error ? { error } : { showing: { ...(data as Showing), joined: on === true } };
}
export async function steerShowing(showing: number, action: "pause" | "resume" | "end"): Promise<ShowingResult> {
  if (!whole(showing, 1)) return { error: FAILED };
  const { data, error } = await asViewer("steer_showing", { p_showing: showing, p_action: String(action) });
  return error ? { error } : { showing: data as Showing | null };
}

export async function votePoll(message: number, choice: number): Promise<Result & { votes?: number[] }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(message, 1) || !small(choice, 1)) return { error: FAILED };
  const { data, error } = await adminClient().rpc("vote_in_poll", { p_user: viewer.id, p_message: message, p_choice: choice });
  return error ? explain(error, "vote_in_poll") : { votes: data as number[] };
}

export async function reportMessage(message: number, reason: string): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(message, 1)) return { error: FAILED };
  const { error } = await adminClient().rpc("report_message", { p_user: viewer.id, p_message: message, p_reason: String(reason) });
  return error ? explain(error, "report_message") : {};
}

/** Takes your own message off the title's page. It stays in the room. */
export async function hideHighlight(message: number): Promise<Result> {
  if (!whole(message, 1)) return { error: FAILED };
  const { error } = await asViewer("hide_highlight", { p_message: message });
  if (!error) refresh();
  return { error };
}

export async function blockAuthor(message: number): Promise<Result> {
  const { error } = await asViewer("block_author", { p_message: message });
  return { error };
}

export async function unblock(username: string): Promise<Result> {
  const { error } = await asViewer("unblock", { p_username: String(username) });
  if (!error) refresh();
  return { error };
}

export type MessageAction = "approve" | "remove" | "mute_hour" | "mute_day";
export async function modMessage(message: number, action: MessageAction): Promise<Result> {
  const { error } = await asViewer("mod_message", { p_message: message, p_action: action });
  if (!error) refresh();
  return { error };
}

export type RoomAction = "lock" | "reopen" | "close" | "slow";
export async function modRoom(room: number, action: RoomAction, seconds?: number): Promise<Result> {
  const { error } = await asViewer("mod_room", { p_room: room, p_action: action, p_seconds: seconds ?? null });
  if (!error) refresh();
  return { error };
}

export async function switchRooms(on: boolean): Promise<Result> {
  const { error } = await asViewer("switch_rooms", { p_on: on === true });
  if (!error) refresh();
  return { error };
}

/** What a browser needs to listen to a room: the person's own short-lived pass, never a secret key. */
export async function chatAccess(): Promise<{ url: string; key: string; token: string } | null> {
  if (browseOnly() || !(await getViewer())) return null;
  const { data } = await (await userClient()).auth.getSession();
  if (!data.session) return null;
  return { url: chatOrigin(env("SUPABASE_URL"), (await headers()).get("host")), key: env("SUPABASE_PUBLISHABLE_KEY"), token: data.session.access_token };
}
