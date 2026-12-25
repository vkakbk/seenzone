"use server";
import { refresh } from "next/cache";
import type { MediaType } from "@/lib/filters";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { getTitle } from "@/lib/tmdb";
import { holdReason } from "@/lib/word-filter";

const FAILED = "That didn't work. Try again.";
const SIGN_IN = "Your sign-in has expired. Sign in again to do that.";
const MESSAGES: Record<string, string> = {
  blocked: "Your account can't do that right now.",
  lists_full: "You have 100 lists already. Delete one first.",
  one_list_full: "This list is full. It can hold 200 titles.",
  removed: "A moderator removed this list, so it can't be changed.",
  own_list: "You can't do that to your own list.",
  too_fast: "You're going a bit fast. Take a break and try again later.",
  not_found: "That list isn't there any more. Refresh the page.",
};
type Result = { error?: string };
const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const real = (type: unknown, id: unknown): boolean => (type === "movie" || type === "tv") && whole(id) && id < 2 ** 31;

function finish(error: { message: string } | null, where: string): Result {
  if (!error) { refresh(); return {}; }
  if (!MESSAGES[error.message]) console.error(`${where} failed`, error);
  return { error: MESSAGES[error.message] ?? FAILED };
}

export async function saveList(input: { id: number | null; name: string; about: string; public: boolean }): Promise<Result & { id?: number }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!input || typeof input.name !== "string" || typeof input.about !== "string" || (input.id !== null && !whole(input.id))) return { error: FAILED };
  const name = input.name.replace(/\s+/g, " ").trim(), about = input.about.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!name) return { error: "Give it a name." };
  if (name.length > 80) return { error: "Keep the name under 80 characters." };
  if (about.length > 500) return { error: "Keep the description under 500 characters." };
  const { data, error } = await adminClient().rpc("save_list", { p_user: viewer.id, p_id: input.id, p_name: name, p_about: about, p_public: input.public === true, p_hold_reason: holdReason(`${name}\n${about}`) });
  return error ? finish(error, "save_list") : { ...finish(null, ""), id: data as number };
}

export async function deleteList(id: number): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(id)) return { error: FAILED };
  // No refresh: this page is about to go away.
  const { error } = await adminClient().rpc("delete_list", { p_user: viewer.id, p_id: id });
  return error ? finish(error, "delete_list") : {};
}

export async function putOnList(list: number, type: MediaType, id: number, on: boolean): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(list) || !real(type, id)) return { error: FAILED };
  if (on === true) {
    const title = await getTitle(type, id).catch(() => null);
    if (!title) return { error: "TMDB isn't answering. Try again." };
    const { error } = await adminClient().rpc("ensure_title", { p_type: type, p_tmdb_id: id, p_name: title.name, p_poster: title.poster, p_year: title.year });
    if (error) return finish(error, "ensure_title");
  }
  return finish((await adminClient().rpc("put_on_list", { p_user: viewer.id, p_id: list, p_type: type, p_tmdb_id: id, p_on: on === true })).error, "put_on_list");
}

export async function moveOnList(list: number, type: MediaType, id: number, to: "up" | "down" | "top"): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(list) || !real(type, id)) return { error: FAILED };
  return finish((await adminClient().rpc("move_on_list", { p_user: viewer.id, p_id: list, p_type: type, p_tmdb_id: id, p_to: to })).error, "move_on_list");
}

export async function reportList(list: number, reason: string, details: string): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(list) || !["spoiler", "abuse", "spam", "other"].includes(reason)) return { error: "Pick a reason." };
  const { error } = await adminClient().rpc("report_list", { p_user: viewer.id, p_id: list, p_reason: reason, p_details: String(details ?? "").slice(0, 500) });
  return error ? finish(error, "report_list") : {};
}

/** Runs as the moderator: the database checks their role and records their name. */
export async function judgeList(list: number, remove: boolean): Promise<Result> {
  return finish((await (await userClient()).rpc("mod_list", { p_id: list, p_remove: remove === true })).error, "mod_list");
}
