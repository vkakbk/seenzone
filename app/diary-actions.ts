"use server";
import { refresh } from "next/cache";
import { isDay } from "@/lib/dates";
import type { MediaType } from "@/lib/filters";
import { adminClient, getViewer } from "@/lib/supabase";
import { report } from "@/lib/report";

export type DateChange = { type: MediaType; id: number; season: number | null; what: "set" | "again" | "remove"; day: string | null };
const ERRORS: Record<string, string> = {
  too_fast: "You're going a bit fast. Take a break and try again later.",
  bad_day: "Pick a day that isn't in the future.",
  not_seen: "Mark it as seen first.",
  same_day: "You already have that day.",
  too_many: "That's 100 times already. Take one off first.",
};

export async function changeDates(c: DateChange): Promise<{ error?: string }> {
  const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 2 ** 31;
  if (!c || (c.type !== "movie" && c.type !== "tv") || !whole(c.id) || (c.type === "tv") !== whole(c.season) || !["set", "again", "remove"].includes(c.what)) return { error: "That title doesn't exist." };
  if (c.day === null ? c.what !== "set" : !isDay(c.day)) return { error: "Pick a day first." };
  const viewer = await getViewer();
  if (!viewer) return { error: "Your sign-in has expired. Sign in again to save this." };
  const { error } = await adminClient().rpc("change_dates", { p_user: viewer.id, p_type: c.type, p_tmdb_id: c.id, p_season: c.season, p_what: c.what, p_day: c.day });
  if (error) {
    if (!ERRORS[error.message]) report("change_dates failed", error);
    return { error: ERRORS[error.message] ?? "That didn't save. Try again." };
  }
  refresh();
  return {};
}
