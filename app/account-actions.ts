"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { Outcome } from "@/app/people-actions";
import type { MediaType } from "@/lib/filters";
import { adminClient, getViewer, signInService, userClient } from "@/lib/supabase";
import { visitorAddress, visitorMay } from "@/lib/visitor";
import { report } from "@/lib/report";

const SIGN_IN = "Your sign-in has expired. Sign in again to do that.";
const FAILED = "That didn't work. Try again.";
const MESSAGES: Record<string, string> = {
  blocked: "You can't do that while you're banned.",
  not_seen: "Mark it as seen first, then rate it.",
  too_fast: "You're going a bit fast. Take a break and try again later.",
  bad_name: "Usernames are 3 to 20 letters, numbers or underscores.",
  same_name: "That's already your username.",
  taken: "That username is taken. Pick another.",
  too_soon: "You changed your username less than 30 days ago.",
  wrong_name: "That isn't your username. Type it exactly as it's shown above.",
  last_superadmin: "You're the only superadmin. Seenzone would have nobody in charge, so this account can't be deleted.",
};
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

async function run(name: string, args: Record<string, unknown>): Promise<string | null> {
  const { error } = await adminClient().rpc(name, args);
  if (!error) return null;
  if (!MESSAGES[error.message]) report(`${name} failed`, error);
  return MESSAGES[error.message] ?? FAILED;
}

export async function rate(input: { type: MediaType; id: number; season: number | null; value: number | null }): Promise<{ error?: string }> {
  const { type, id, season, value } = input ?? {};
  const whole = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
  if ((type !== "movie" && type !== "tv") || !whole(id, 1, 2 ** 31 - 1) || (type === "tv" ? !whole(season, 0, 10_000) : season !== null) || (value !== null && !whole(value, 1, 10))) return { error: FAILED };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const error = await run("rate", { p_user: viewer.id, p_type: type, p_tmdb_id: id, p_season: season, p_value: value });
  if (error) return { error };
  refresh();
  return {};
}

export async function changeUsername(form: FormData): Promise<Outcome> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const error = await run("change_username", { p_user: viewer.id, p_username: text(form, "username").toLowerCase() });
  if (error) return { error };
  refresh();
  return { done: "Username changed." };
}

/** Sends one code to the address you have now and one to the new one. */
export async function askEmailChange(form: FormData): Promise<Outcome> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const email = text(form, "email").toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return { error: "Enter a full email address, like you@example.com." };
  if (email === viewer.email) return { error: "That's already your email address." };
  if (!(await visitorMay(["code", "code_day"], { limit: "code_to", email }))) return { error: "Too many tries. Wait an hour, then try again." };
  const db = await userClient(), server = adminClient();
  const [throwaway, banned, notices] = await Promise.all([server.rpc("email_blocked", { p_email: email }), server.rpc("email_banned", { p_email: email }), db.rpc("my_notices").single()]);
  if (throwaway.error || banned.error || notices.error) return { error: FAILED };
  if (throwaway.data) return { error: "Temporary email addresses don't work here. Use your regular one." };
  if ((notices.data as { banned: boolean }).banned) return { error: MESSAGES.blocked };
  const sent = { done: `Check both inboxes. If ${email} can be used here, there's a code in each.` };
  if (banned.data) return sent; // the same answer as always, so nobody can test who's banned
  const { error } = await (await signInService(await visitorAddress())).updateUser({ email });
  if (error?.status === 429) return { error: "You just asked for codes. Wait a minute, then try again." };
  // Saying "someone already uses that address" would tell people who has an account.
  if (error && error.code !== "email_exists") {
    report("updateUser failed", error);
    return { error: "The codes couldn't be sent. Try again soon." };
  }
  refresh();
  return sent;
}

export async function confirmEmailChange(form: FormData): Promise<Outcome> {
  const viewer = await getViewer();
  if (!viewer?.email) return { error: SIGN_IN };
  const next = text(form, "email").toLowerCase();
  const [here, there] = ["old", "new"].map((n) => text(form, n).replace(/\s/g, ""));
  if (!/^\d{8}$/.test(here) || !/^\d{8}$/.test(there)) return { error: "Enter the 8 digits from each email." };
  if (!(await visitorMay(["guess"], { limit: "guess_for", email: next }))) return { error: "Too many tries. Wait 15 minutes, then ask for new codes." };
  const sender = await signInService(await visitorAddress());
  // A code only works once, so on a second try one of them may already be used up. Whichever call finishes the change counts.
  const first = await sender.verifyOtp({ email: viewer.email, token: here, type: "email_change" });
  const { data, error } = await sender.verifyOtp({ email: next, token: there, type: "email_change" });
  if (error?.status === 429) return { error: "Too many tries. Wait a few minutes." };
  if (![first.data.user, data.user].some((u) => u?.email === next)) return { error: "One of those codes is wrong or has expired. Check them, or ask for new ones." };
  refresh();
  return { done: "Email changed. Use the new address next time you sign in." };
}

export async function deleteAccount(form: FormData): Promise<Outcome> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const error = await run("delete_account", { p_user: viewer.id, p_username: text(form, "username").toLowerCase() });
  if (error) return { error };
  await (await userClient()).auth.signOut({ scope: "local" });
  redirect("/goodbye");
}
