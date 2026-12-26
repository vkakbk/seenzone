"use server";
import { refresh } from "next/cache";
import { starNow } from "@/lib/stars";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { report } from "@/lib/report";

const MESSAGES: Record<string, string> = {
  blocked: "You can't do that while you're banned.",
  cant_follow: "You can't follow this person.",
  follow_full: "You follow 1,000 people already. Stop following someone first.",
  stars_full: "You follow 200 already. Stop following someone first.",
  not_mutual: "You both need to follow each other first.",
  too_fast: "You're going a bit fast. Take a break and try again later.",
  not_found: "That person isn't here any more. Refresh the page.",
};
type Result = { error?: string };

function finish(error: { message: string } | null, where: string): Result {
  if (!error) { refresh(); return {}; }
  if (!MESSAGES[error.message]) report(`${where} failed`, error);
  return { error: MESSAGES[error.message] ?? "That didn't work. Try again." };
}

export async function setFollow(username: string, on: boolean): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Your sign-in has expired. Sign in again to do that." };
  const { error } = await adminClient().rpc("set_follow", { p_user: viewer.id, p_username: String(username), p_on: on === true });
  return finish(error, "set_follow");
}
/** An actor, director or anyone else TMDB lists. */
export async function followStar(id: number, on: boolean): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Your sign-in has expired. Sign in again to do that." };
  if (!Number.isSafeInteger(id) || id < 1 || id >= 2 ** 31) return { error: "That didn't work. Try again." };
  const star = on === true ? await starNow(id).catch(() => null) : { id };
  if (!star || "gone" in star) return { error: "TMDB isn't answering. Try again." };
  return finish((await adminClient().rpc("follow_star", { p_user: viewer.id, p_star: star, p_on: on === true })).error, "follow_star");
}
export async function dropFollower(username: string): Promise<Result> {
  return finish((await (await userClient()).rpc("drop_follower", { p_username: String(username) })).error, "drop_follower");
}
export async function blockPerson(username: string): Promise<Result> {
  return finish((await (await userClient()).rpc("block_person", { p_username: String(username) })).error, "block_person");
}
export async function askMatch(username: string): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Your sign-in has expired. Sign in again to do that." };
  return finish((await adminClient().rpc("ask_match", { p_user: viewer.id, p_username: String(username) })).error, "ask_match");
}
export async function askTaste(username: string): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Your sign-in has expired. Sign in again to do that." };
  return finish((await adminClient().rpc("ask_taste", { p_user: viewer.id, p_username: String(username) })).error, "ask_taste");
}
export async function endTaste(username: string): Promise<Result> {
  return finish((await (await userClient()).rpc("end_taste", { p_username: String(username) })).error, "end_taste");
}
export async function endMatch(username: string): Promise<Result> {
  return finish((await (await userClient()).rpc("end_match", { p_username: String(username) })).error, "end_match");
}
