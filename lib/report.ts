import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { isNoise, placeOf, wordsOf } from "./scrub";

const HOUR = 3_600_000;
const told = new Map<string, number>(); // for when the database can't keep count

/** Sends a short message to a phone or a chat, if ALERT_WEBHOOK is set. It says where, never what, because the service it goes through can read it. */
async function tell(text: string): Promise<void> {
  const to = process.env.ALERT_WEBHOOK;
  if (!to) return;
  const host = URL.canParse(to) ? new URL(to).hostname : "";
  const chat = /(^|\.)discord(app)?\.com$/.test(host) ? "content" : host === "hooks.slack.com" ? "text" : null;
  const res = await fetch(to, {
    method: "POST", signal: AbortSignal.timeout(5000),
    headers: { "content-type": chat ? "application/json" : "text/plain; charset=utf-8" },
    body: chat ? JSON.stringify({ [chat]: text }) : text,
  });
  if (!res.ok) throw new Error(`the alert was refused with ${res.status}`);
}

/** For news that isn't a fault. Never throws. */
export async function alertAdmins(text: string): Promise<void> {
  try { await tell(`Seenzone: ${text}`); } catch (failed) { console.error("The alert couldn't be sent:", wordsOf(failed)); }
}

/** Keeps a note of a problem for Moderate, Problems, and sends an alert when it's a new one. Never throws. */
export async function note(place: string, error: unknown, browser = false): Promise<void> {
  if (isNoise(error)) return;
  const words = wordsOf(error), mark = createHash("sha256").update(`${browser}|${place}|${words.replace(/\d+/g, "0")}`).digest("hex").slice(0, 40);
  let tellThem = false, saved = false;
  try {
    const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
    if (url && key) {
      const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error: failed } = await db.rpc("note_problem", { p_mark: mark, p_place: place.slice(0, 200), p_words: words, p_browser: browser }).abortSignal(AbortSignal.timeout(5000));
      if (failed) throw failed;
      saved = true;
      tellThem = data === true;
    }
  } catch (failed) {
    console.error("A problem couldn't be saved:", wordsOf(failed));
  }
  if (!saved && !browser && (told.get(mark) ?? 0) < Date.now() - HOUR) {
    if (told.size > 200) told.clear();
    told.set(mark, Date.now());
    tellThem = true;
  }
  if (!tellThem) return;
  try {
    await tell(saved ? `Seenzone: something went wrong (${place}). See Moderate, Problems.` : `Seenzone: something went wrong (${place}), and the database can't be reached.`);
  } catch (failed) {
    console.error("The alert couldn't be sent:", wordsOf(failed));
  }
}

const outside = <T>(job: () => T): T => ((globalThis as { outsidePages?: (job: () => T) => T }).outsidePages ?? ((j) => j()))(job);

/** For the server's own code: writes the full error to the log, then notes it once the visitor has their answer. */
export function report(place: string, error: unknown): void {
  console.error(place, error);
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const job = () => outside(() => note(place, error));
  try { after(job); } catch { void job(); } // not every caller is answering a visitor
}

export const reportPage = (path: string, kind: string, error: unknown) => outside(() => note(`${kind} ${placeOf(path)}`, error));
