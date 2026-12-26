"use server";
import { refresh } from "next/cache";
import { clean } from "@/lib/clean";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { getTitle } from "@/lib/tmdb";
import { report } from "@/lib/report";

// Every one of these runs as the signed-in person. The database checks their role and writes their name in the log.
export type Outcome = { error?: string; done?: string };

const MESSAGES: Record<string, string> = {
  blocked: "Your account can't do that.",
  staff_target: "You can't do that to yourself or to other staff.",
  banned_target: "They're banned. Lift the ban first.",
  own_decision: "Someone else has to decide this one, because it was your call.",
  already_appealed: "You've already appealed this.",
  two_featured: "Two titles are featured already. Take one down first.",
  not_found: "That isn't there any more, or something is missing. Refresh the page and try again.",
};
const text = (form: FormData, name: string) => clean(form.get(name));
const id = (form: FormData) => { const n = Number(form.get("id")); return Number.isSafeInteger(n) && n > 0 ? n : 0; };

async function run(name: string, args: object, done = "Done."): Promise<Outcome & { data?: unknown }> {
  const { data, error } = await (await userClient()).rpc(name, args);
  if (error) {
    if (!MESSAGES[error.message]) report(`${name} failed`, error);
    return { error: MESSAGES[error.message] ?? "That didn't work. Check what you typed and try again." };
  }
  refresh();
  return { done, data };
}
export async function clearProblem(id: number): Promise<{ error?: string }> {
  return only(await run("clear_problem", { p_id: Number(id) || 0 }));
}
const only = ({ error, done }: Outcome): Outcome => ({ error, done });

export async function strike(form: FormData): Promise<Outcome> {
  const note = text(form, "note");
  if (note.length < 3) return { error: "Say what they did. They'll see this." };
  const r = await run("give_strike", { p_username: text(form, "username"), p_rule: text(form, "rule"), p_note: note, p_from: text(form, "from") || null });
  if (r.error) return only(r);
  const n = (r.data as { number: number }[])[0].number;
  return { done: `Strike ${n} given.${["", " It's a warning.", " They're banned for 1 day.", " They're banned for 7 days."][n] ?? " They're banned for good."}` };
}
export async function ban(form: FormData): Promise<Outcome> {
  const days = text(form, "days");
  return only(await run("ban_person", { p_username: text(form, "username"), p_reason: text(form, "reason"), p_days: days === "forever" ? null : Number(days) || 0 }, "Banned."));
}
export async function undo(form: FormData): Promise<Outcome> {
  return only(await run("undo_penalty", { p_type: text(form, "type"), p_id: id(form) }));
}
export async function setRole(form: FormData): Promise<Outcome> {
  return only(await run("set_role", { p_username: text(form, "username"), p_role: text(form, "role") }, "Role changed."));
}
export async function appeal(form: FormData): Promise<Outcome> {
  const body = text(form, "body");
  if (body.length < 10) return { error: "Write a little more. Ten characters is enough." };
  return only(await run("make_appeal", { p_type: text(form, "type"), p_id: id(form), p_body: body.slice(0, 1000) }, "Appeal sent."));
}
export async function decideAppeal(form: FormData): Promise<Outcome> {
  const answer = text(form, "answer");
  if (answer !== "overturn" && answer !== "uphold") return { error: "Pick an answer." };
  return only(await run("decide_appeal", { p_id: id(form), p_overturn: answer === "overturn", p_reply: text(form, "reply") }));
}
export async function answerComplaint(form: FormData): Promise<Outcome> {
  const acted = text(form, "acted"), answer = text(form, "answer");
  if (acted !== "yes" && acted !== "no") return { error: "Pick an answer." };
  if (answer.length < 3) return { error: "Write an answer first. They'll see it on their page." };
  return only(await run("answer_complaint", { p_id: id(form), p_acted: acted === "yes", p_answer: answer.slice(0, 2000) }));
}
export async function makeInvite(form: FormData): Promise<Outcome> {
  return only(await run("create_invite", { p_note: text(form, "note"), p_uses: Number(text(form, "uses")) || 0 }, "Invite made."));
}
export async function revokeInvite(form: FormData): Promise<Outcome> {
  return only(await run("revoke_invite", { p_id: id(form) }));
}
export async function setInviteOnly(form: FormData): Promise<Outcome> {
  return only(await run("set_invite_only", { p_on: text(form, "on") === "yes" }));
}
export async function readNotices(): Promise<void> {
  if (!(await getViewer())) return;
  await run("read_notices", {});
}
export async function feature(form: FormData): Promise<Outcome> {
  const type = text(form, "type"), tmdb = id(form), on = text(form, "on") === "yes";
  const viewer = await getViewer();
  if (viewer?.role !== "admin" && viewer?.role !== "superadmin") return { error: MESSAGES.blocked };
  if ((type !== "movie" && type !== "tv") || !tmdb || tmdb >= 2 ** 31) return { error: MESSAGES.not_found };
  if (on) {
    // Nobody may have marked it yet, so make sure we have it.
    const title = await getTitle(type, tmdb).catch(() => null);
    if (!title) return { error: "TMDB isn't answering. Try again." };
    const { error } = await adminClient().rpc("ensure_title", { p_type: type, p_tmdb_id: tmdb, p_name: title.name, p_poster: title.poster, p_year: title.year });
    if (error) return { error: "That didn't work. Try again." };
  }
  return only(await run("feature_title", { p_type: type, p_tmdb_id: tmdb, p_on: on }, on ? "It's on the home page." : "Taken off the home page."));
}
