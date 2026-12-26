"use server";
import { refresh } from "next/cache";
import type { Spot } from "@/app/room-actions";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { report } from "@/lib/report";

type Result = { error?: string };
const MESSAGES: Record<string, string> = {
  blocked: "Your account can't do that right now.",
  muted: "A moderator has muted you for now, so you can't plan one.",
  bad_time: "Pick a time at least half an hour from now, and within the next month.",
  not_seen: "Mark it as seen first, then plan a night for it.",
  room_closed: "A moderator has closed this room.",
  night_clash: "There's already a room night around that time. Join that one, or pick a time 3 hours away from it.",
  nights_full: "This room already has 3 nights planned. Join one of those?",
  too_fast: "You've planned a few already today. Try again tomorrow.",
  not_found: "That night isn't on any more. Refresh the page.",
};
const SIGN_IN = "Your sign-in has expired. Sign in again to do that.";
function done(name: string, error: { message: string } | null): Result {
  if (!error) { refresh(); return {}; }
  if (!MESSAGES[error.message]) report(`${name} failed`, error);
  return { error: MESSAGES[error.message] ?? "That didn't work. Try again." };
}
const whole = (v: unknown, min: number, max = 2 ** 31): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min && v < max;

export async function planNight(spot: Spot, at: string): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const film = spot?.type === "movie";
  if (!whole(spot?.id, 1) || (film ? spot.season !== null || spot.episode !== null : spot.type !== "tv" || !whole(spot.season, 0) || !whole(spot.episode, 0))) return { error: MESSAGES.not_found };
  const when = new Date(String(at));
  if (Number.isNaN(when.getTime()) || Math.abs(when.getTime() - Date.now()) > 400 * 86_400_000) return { error: MESSAGES.bad_time };
  const { error } = await adminClient().rpc("plan_night", { p_user: viewer.id, p_type: spot.type, p_tmdb_id: spot.id, p_season: spot.season, p_episode: spot.episode, p_at: when.toISOString() });
  return done("plan_night", error);
}

export async function joinNight(night: number, on: boolean): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(night, 1, 2 ** 53)) return { error: MESSAGES.not_found };
  const { error } = await adminClient().rpc("join_night", { p_user: viewer.id, p_night: night, p_on: on === true });
  return done("join_night", error);
}

export async function callOffNight(night: number): Promise<Result> {
  if (!whole(night, 1, 2 ** 53)) return { error: MESSAGES.not_found };
  const { error } = await (await userClient()).rpc("call_off_night", { p_night: night });
  return done("call_off_night", error);
}
