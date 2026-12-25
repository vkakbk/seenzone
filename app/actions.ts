"use server";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isOut, safeNext, type MediaType } from "@/lib/filters";
import { isDay } from "@/lib/dates";
import { browseOnly } from "@/lib/env";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { getSeason, getTitle } from "@/lib/tmdb";

export type SeenChange = { type: MediaType; id: number; seen: boolean; season?: number; episodes?: number[]; day?: string };

const wholeNumber = (v: unknown, min: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v < 2 ** 31;

export async function setSeen(change: SeenChange): Promise<{ error?: string }> {
  const { type, id, season, episodes } = change ?? {};
  const tv = type === "tv";
  if ((type !== "movie" && !tv) || !wholeNumber(id, 1)) return { error: "That title doesn't exist." };
  if (tv && (!wholeNumber(season, 0) || !Array.isArray(episodes) || !episodes.length || episodes.length > 2000 || !episodes.every((e) => wholeNumber(e, 0))))
    return { error: "Pick at least one episode." };

  const viewer = await getViewer();
  if (!viewer) return { error: "Your sign-in has expired. Sign in again to save this." };

  try {
    if (change.seen === true) {
      // Check against TMDB, so nobody can mark made-up titles or unreleased ones.
      const title = await getTitle(type, id);
      if (tv) {
        const out = new Set((await getSeason(id, season!)).filter((e) => isOut(e.airDate, new Date())).map((e) => e.number));
        if (!episodes!.every((e) => out.has(e))) return { error: "That episode isn't out yet." };
      } else if (!isOut(title.released, new Date())) return { error: "That film isn't out yet." };

      const { error } = await adminClient().rpc("mark_seen", {
        p_user: viewer.id, p_type: type, p_tmdb_id: id, p_name: title.name, p_poster: title.poster,
        p_year: title.year, p_season: tv ? season : null, p_episodes: tv ? episodes : null,
        p_day: isDay(change.day) ? change.day : null, // theirs, so something watched late at night lands on the right day
      });
      if (error?.code === "42501") return { error: "Your account is suspended, so you can't mark titles." };
      if (error) throw error;
    } else {
      const db = await userClient();
      const { data: title, error: lookup } = await db.from("titles").select("id").eq("media_type", type).eq("tmdb_id", id).maybeSingle();
      if (lookup) throw lookup;
      if (title) {
        let gone = db.from("seen").delete().eq("user_id", viewer.id).eq("title_id", title.id);
        if (tv) gone = gone.eq("season_number", season!).in("episode_number", episodes!);
        const { error } = await gone;
        if (error) throw error;
      }
    }
  } catch (e) {
    console.error("setSeen failed", e);
    return { error: "That didn't save. Try again." };
  }
  refresh();
  return {};
}

export type AuthState = { step: "email" | "code"; email?: string; username?: string; invite?: string; error?: string };

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** One action for both forms: ask for a code, then check it. */
export async function authenticate(prev: AuthState, form: FormData): Promise<AuthState> {
  if (browseOnly()) return { step: "email", error: "Accounts are off in this preview." };
  const intent = text(form, "intent");
  if (intent === "restart") return { step: "email", email: prev.email, username: prev.username, invite: prev.invite };

  const email = text(form, "email").toLowerCase();
  const db = await userClient();

  if (intent === "verify") {
    const code = text(form, "code").replace(/\s/g, "");
    const back: AuthState = { ...prev, step: "code", email };
    if (!/^\d{6}$/.test(code)) return { ...back, error: "Enter the 6 digits from the email." };
    const { error } = await db.auth.verifyOtp({ email, token: code, type: "email" });
    if (error?.status === 429) return { ...back, error: "Too many tries. Wait a few minutes." };
    if (error) return { ...back, error: "That code is wrong or has expired. Check it, or start again for a new one." };
    const next = safeNext(form.get("next"));
    redirect(prev.username && next === "/" ? "/welcome" : next); // someone new, who wasn't on their way anywhere
  }

  const joining = intent === "join";
  const username = joining ? text(form, "username").toLowerCase() : undefined;
  const invite = text(form, "invite") || undefined;
  const again: AuthState = { step: "email", email, username, invite };
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return { ...again, error: "Enter a full email address, like you@example.com." };
  if (joining) {
    if (!/^[a-z0-9_]{3,20}$/.test(username!)) return { ...again, error: "Usernames are 3 to 20 letters, numbers or underscores." };
    if (form.get("adult") !== "on") return { ...again, error: "You need to be 18 or older to join." };
    const { data: taken, error } = await adminClient().rpc("username_taken", { p_username: username, p_email: email });
    if (error) {
      console.error("username_taken failed", error);
      return { ...again, error: "Sign-up isn't working right now. Try again soon." };
    }
    const { data: blocked, error: failed } = await adminClient().rpc("email_blocked", { p_email: email });
    if (failed) {
      console.error("email_blocked failed", failed);
      return { ...again, error: "Sign-up isn't working right now. Try again soon." };
    }
    const { data: banned } = await adminClient().rpc("email_banned", { p_email: email });
    if (blocked) return { ...again, error: "Temporary email addresses don't work here. Use your regular one." };
    const { data: required, error: unsure } = await adminClient().rpc("invite_works", { p_code: invite ?? "" }).then(async (r) => (r.error || r.data ? { data: false, error: r.error } : await db.rpc("invite_required")));
    if (unsure) {
      console.error("invite check failed", unsure);
      return { ...again, error: "Sign-up isn't working right now. Try again soon." };
    }
    if (required) return { ...again, error: "Seenzone is invite only for now. Check your invite code, or ask for a new one." };
    if (taken) return { ...again, error: "That username is taken. Pick another." };
    if (banned) return { step: "code", email, username, invite }; // looks like anyone else's answer, so nobody can test who's banned
  }

  const { error } = await db.auth.signInWithOtp({
    email,
    options: joining ? { shouldCreateUser: true, data: { username, adult_confirmed: true, invite } } : { shouldCreateUser: false },
  });
  // Don't reveal whether an address has an account.
  if (error && error.code !== "otp_disabled") {
    if (error.status === 429) return { ...again, error: "You just asked for a code. Wait a minute, then try again." };
    console.error("signInWithOtp failed", error);
    return { ...again, error: "The code couldn't be sent. Try again soon." };
  }
  return { step: "code", email, username, invite };
}

export async function signOut() {
  const db = await userClient();
  await db.auth.signOut({ scope: "local" });
  redirect("/");
}

/** Remembers which country's cinemas and watch options to show. */
export async function setCountry(code: string): Promise<void> {
  if (typeof code !== "string" || !/^[A-Z]{2}$/.test(code)) return;
  (await cookies()).set("country", code, { maxAge: 365 * 86_400, httpOnly: true, sameSite: "lax", path: "/" });
  refresh();
}
