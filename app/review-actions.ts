"use server";
import { refresh } from "next/cache";
import type { MediaType } from "@/lib/filters";
import { clean } from "@/lib/clean";
import { withoutMarks } from "@/lib/spoilers";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { holdReason } from "@/lib/word-filter";
import { report } from "@/lib/report";

const MESSAGES: Record<string, string> = {
  blocked: "Your account can't do that right now.",
  not_seen: "Mark it as seen first, then review it.",
  too_fast: "You're going a bit fast. Take a break and try again later.",
  removed: "A moderator removed this review, so it can't be changed.",
  own_review: "You can't do that to your own review.",
  not_found: "That review isn't there any more. Refresh the page.",
};
const SIGN_IN = "Your sign-in has expired. Sign in again to do that.";
const FAILED = "That didn't work. Try again.";

function explain(error: { message: string }, where: string): string {
  if (MESSAGES[error.message]) return MESSAGES[error.message];
  report(`${where} failed`, error);
  return FAILED;
}
const whole = (v: unknown, min: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min;

export async function saveReview(input: { type: MediaType; id: number; season: number | null; body: string; spoiler: boolean }): Promise<{ error?: string; held?: boolean }> {
  const { type, id, season, body } = input ?? {};
  if ((type !== "movie" && type !== "tv") || !whole(id, 1) || (type === "tv" ? !whole(season, 0) : season !== null) || typeof body !== "string")
    return { error: FAILED };
  const text = clean(body);
  if (withoutMarks(text).trim().length < 10) return { error: "Write a little more. Ten characters is enough." };
  if (text.length > 4000) return { error: "That's over 4,000 characters. Trim it a little." };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const { data, error } = await adminClient().rpc("save_review", {
    p_user: viewer.id, p_type: type, p_tmdb_id: id, p_season: season, p_body: text,
    // Checked without the spoiler marks, so they can't be used to split a word up.
    p_spoiler: input.spoiler === true, p_hold_reason: holdReason(withoutMarks(text)) ?? holdReason(text),
  });
  if (error) return { error: explain(error, "save_review") };
  refresh();
  return { held: data === "held" };
}

export async function deleteReview(review: number): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(review, 1)) return { error: FAILED };
  const { error } = await adminClient().rpc("delete_review", { p_user: viewer.id, p_review: review });
  if (error) return { error: explain(error, "delete_review") };
  refresh();
  return {};
}

export type VoteResult = { error: string } | { error?: undefined; score: number | null; frozen: boolean; counts: boolean };

export async function voteReview(review: number, value: -1 | 0 | 1): Promise<VoteResult> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(review, 1) || ![-1, 0, 1].includes(value)) return { error: FAILED };
  const { data, error } = await adminClient().rpc("cast_vote", { p_user: viewer.id, p_review: review, p_value: value }).single();
  if (error) return { error: explain(error, "cast_vote") };
  return data as { score: number | null; frozen: boolean; counts: boolean };
}

export async function reportReview(review: number, reason: string, details: string): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(review, 1) || !["spoiler", "abuse", "spam", "other"].includes(reason)) return { error: "Pick a reason." };
  const { error } = await adminClient().rpc("report_review", { p_user: viewer.id, p_review: review, p_reason: reason, p_details: clean(details).slice(0, 500) });
  return error ? { error: explain(error, "report_review") } : {};
}

export type Decision = "approve" | "remove" | "spoiler" | "keep_votes" | "void_votes";

/** Runs as the moderator: the database checks their role and records their name. */
export async function decide(review: number, action: Decision): Promise<{ error?: string }> {
  const db = await userClient();
  const { error } = await db.rpc("mod_decide", { p_review: review, p_action: action });
  if (error) return { error: explain(error, "mod_decide") };
  refresh();
  return {};
}
