"use server";
import { refresh } from "next/cache";
import type { Outcome } from "@/app/people-actions";
import type { MediaType } from "@/lib/filters";
import { adminClient, getViewer } from "@/lib/supabase";
import { redirect } from "next/navigation";
import { isOut } from "@/lib/filters";
import { getTitle } from "@/lib/tmdb";
import { report } from "@/lib/report";

const FAILED = "That didn't work. Try again.";
const SIGN_IN = "Your sign-in has expired. Sign in again to do that.";
const MESSAGES: Record<string, string> = {
  blocked: "You can't do that while you're banned.",
  already_seen: "You've already seen this one.",
  not_seen: "Mark it as seen first.",
  too_fast: "You're going a bit fast. Take a break and try again later.",
  list_full: "Your list is full. Take something off it first.",
  six_favourites: "You have 6 favourites already. Take one off first.",
  not_found: "That isn't there any more. Refresh the page.",
};
const real = (type: unknown, id: unknown): boolean => (type === "movie" || type === "tv") && typeof id === "number" && Number.isInteger(id) && id > 0 && id < 2 ** 31;

async function run(name: string, args: object): Promise<{ error?: string }> {
  const { error } = await adminClient().rpc(name, args);
  if (error) {
    if (!MESSAGES[error.message]) report(`${name} failed`, error);
    return { error: MESSAGES[error.message] ?? FAILED };
  }
  refresh();
  return {};
}

export async function setWant(type: MediaType, id: number, on: boolean): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!real(type, id)) return { error: FAILED };
  if (on === true) {
    // Nobody may have marked it yet, so make sure we have it. Checked with TMDB, so nobody can add made-up titles.
    const title = await getTitle(type, id).catch(() => null);
    if (!title) return { error: "TMDB isn't answering. Try again." };
    const { error } = await adminClient().rpc("ensure_title", { p_type: type, p_tmdb_id: id, p_name: title.name, p_poster: title.poster, p_year: title.year });
    if (error) return { error: FAILED };
  }
  return run("set_want", { p_user: viewer.id, p_type: type, p_tmdb_id: id, p_on: on === true });
}

/** "Not for me", on a suggestion. */
export async function skipTitle(type: MediaType, id: number): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!real(type, id)) return { error: FAILED };
  const title = await getTitle(type, id).catch(() => null);
  if (!title) return { error: "TMDB isn't answering. Try again." };
  const { error } = await adminClient().rpc("ensure_title", { p_type: type, p_tmdb_id: id, p_name: title.name, p_poster: title.poster, p_year: title.year });
  if (error) return { error: FAILED };
  return run("skip_title", { p_user: viewer.id, p_type: type, p_tmdb_id: id });
}

export async function setFavourite(type: MediaType, id: number, on: boolean): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!real(type, id)) return { error: FAILED };
  return run("set_favourite", { p_user: viewer.id, p_type: type, p_tmdb_id: id, p_on: on === true });
}

export async function saveProfile(form: FormData): Promise<Outcome> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const colour = Number(form.get("colour")), picture = /^(movie|tv):(\d{1,9})$/.exec(String(form.get("picture") ?? ""));
  if (!Number.isInteger(colour) || colour < 0 || colour > 7) return { error: "Pick a colour." };
  const r = await run("save_profile", { p_user: viewer.id, p_colour: colour, p_type: picture?.[1] ?? null, p_tmdb_id: picture ? Number(picture[2]) : null, p_show_seen: form.get("show") === "on" });
  return r.error ? r : { done: "Profile saved." };
}

/** The welcome page: films they love become seen, with no date, and favourites. */
export async function saveLoved(ids: number[]): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  if (!Array.isArray(ids) || !ids.length || ids.length > 6 || !ids.every((id) => real("movie", id))) return { error: "Pick up to 6 films." };
  const titles = await Promise.all(ids.map((id) => getTitle("movie", id).catch(() => null)));
  if (titles.includes(null)) return { error: "TMDB isn't answering. Try again." };
  const films = titles.filter((t) => t !== null).filter((t) => isOut(t.released, new Date()));
  const server = adminClient();
  for (const [name, args] of [
    ["may_import", { p_user: viewer.id }],
    ["import_titles", { p_user: viewer.id, p_items: films.map((t) => ({ type: "movie", id: t.id, name: t.name, poster: t.poster, year: t.year, want: false, seen_on: null, rating: null, season: null, episode: null })) }],
    ...films.map((t) => ["set_favourite", { p_user: viewer.id, p_type: "movie", p_tmdb_id: t.id, p_on: true }] as const),
  ] as const) {
    const { error } = await server.rpc(name, args);
    if (error?.message === "six_favourites") break; // they had some already
    if (error) {
      if (!MESSAGES[error.message]) report(`${name} failed`, error);
      return { error: MESSAGES[error.message] ?? FAILED };
    }
  }
  redirect("/welcome?done=1");
}
