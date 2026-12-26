"use server";
import { refresh } from "next/cache";
import { clean } from "@/lib/clean";
import { browseOnly } from "@/lib/env";
import type { ReviewReply } from "@/lib/reviews";
import { withoutMarks } from "@/lib/spoilers";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { holdReason } from "@/lib/word-filter";
import { report } from "@/lib/report";

const MESSAGES: Record<string, string> = {
  blocked: "Your account can't do that right now.",
  cant_reply: "You can't reply to this review.",
  no_links_yet: "New accounts can't post links for the first day.",
  too_fast: "That's a lot of replies. Take a break and try again later.",
  own_reply: "You can't do that to your own reply.",
  not_found: "That isn't there any more. Refresh the page.",
};
const SIGN_IN = "Your sign-in has expired. Sign in again to do that.";
const FAILED = "That didn't work. Try again.";
function explain(error: { message: string }, where: string): string {
  if (!MESSAGES[error.message]) report(`${where} failed`, error);
  return MESSAGES[error.message] ?? FAILED;
}
const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;

export async function loadReplies(review: number): Promise<{ error?: string; list?: ReviewReply[] }> {
  if (browseOnly() || !whole(review)) return { error: FAILED };
  const { data, error } = await (await userClient()).rpc("list_replies", { p_review: review });
  return error ? { error: explain(error, "list_replies") } : { list: data as ReviewReply[] };
}

export async function sendReply(review: number, body: string, spoiler: boolean): Promise<{ error?: string; list?: ReviewReply[] }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const text = clean(body);
  if (!whole(review)) return { error: FAILED };
  if (!text) return { error: "Write something first." };
  if (text.length > 500) return { error: "That's over 500 characters. Trim it a little." };
  const { error } = await adminClient().rpc("reply_to_review", { p_user: viewer.id, p_review: review, p_body: text, p_spoiler: spoiler === true, p_hold_reason: holdReason(withoutMarks(text)) ?? holdReason(text) });
  return error ? { error: explain(error, "reply_to_review") } : loadReplies(review);
}

export async function deleteReply(reply: number, review: number): Promise<{ error?: string; list?: ReviewReply[] }> {
  if (!whole(reply)) return { error: FAILED };
  const { error } = await (await userClient()).rpc("delete_review_reply", { p_reply: reply });
  return error ? { error: explain(error, "delete_review_reply") } : loadReplies(review);
}

export async function reportReply(reply: number, reason: string, details: string): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!whole(reply) || !["spoiler", "abuse", "spam", "other"].includes(reason)) return { error: "Pick a reason." };
  const { error } = await adminClient().rpc("report_reply", { p_user: viewer.id, p_reply: reply, p_reason: reason, p_details: clean(details).slice(0, 500) });
  return error ? { error: explain(error, "report_reply") } : {};
}

export async function judgeReply(reply: number, action: "approve" | "remove" | "spoiler"): Promise<{ error?: string }> {
  const { error } = await (await userClient()).rpc("mod_reply", { p_reply: reply, p_action: action });
  if (error) return { error: explain(error, "mod_reply") };
  refresh();
  return {};
}
