import "server-only";
import { lookAgain, type Row } from "./fresh";
import { fewAtATime } from "./schedule";
import { starNow } from "./stars";
import { adminClient } from "./supabase";
import { titleNow } from "./tmdb";
import { report } from "./report";

const MINUTE = 60_000, AT_ONCE = 20;
let next = 0;

/** Once a day, see what the actors and directors people follow are doing next. */
async function checkStars(): Promise<{ asked: number; saved: number }> {
  const { data, error } = await adminClient().rpc("stale_stars", { p_limit: AT_ONCE });
  if (error) throw error;
  const saved = await fewAtATime(data as number[], 4, async (id) => {
    const star = await starNow(id).catch(() => null);
    if (!star) return false;
    const { error: failed } = await adminClient().rpc("refresh_star", { p_star: star });
    if (failed) throw failed;
    return true;
  });
  return { asked: saved.length, saved: saved.filter(Boolean).length };
}

async function checkTitles(): Promise<{ asked: number; saved: number }> {
  const { data, error } = await adminClient().rpc("stale_titles", { p_limit: AT_ONCE });
  if (error) throw error;
  const rows = data as Row[], found = await lookAgain(rows, (r) => titleNow(r.type, r.id));
  if (found.length) {
    const { error: failed } = await adminClient().rpc("refresh_titles", { p_titles: found });
    if (failed) throw failed;
  }
  return { asked: rows.length, saved: found.length };
}

/** Everything that's due, for the daily job. Each title is only handed out once an hour, so this always ends. Stops early if TMDB isn't answering. */
export async function freshenAll(until: number): Promise<{ saved: number; finished: boolean }> {
  let saved = 0, silent = 0;
  while (Date.now() < until) {
    const [titles, stars] = [await checkTitles(), await checkStars()], asked = titles.asked + stars.asked, got = titles.saved + stars.saved;
    saved += got;
    if (!asked) return { saved, finished: true };
    silent = got ? 0 : silent + 1;
    if (silent === 3) throw new Error("TMDB didn't answer for 3 batches in a row");
  }
  return { saved, finished: false };
}

/** Keeps names and posters under TMDB's six months. Runs after a page has been answered, so nobody waits for it, and usually finds nothing to do. */
export async function freshen(): Promise<void> {
  // The browser tests talk to a pretend TMDB, which mustn't rewrite real titles.
  if (process.env.TMDB_API_URL || Date.now() < next) return;
  next = Date.now() + 10 * MINUTE;
  try {
    const titles = await checkTitles(), stars = await checkStars();
    if (titles.saved || stars.saved) next = Date.now() + MINUTE; // there may be more
  } catch (error) {
    report("freshen failed", error);
  }
}
