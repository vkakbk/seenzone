import "server-only";
import { lookAgain, type Row } from "./fresh";
import { fewAtATime } from "./schedule";
import { starNow } from "./stars";
import { adminClient } from "./supabase";
import { titleNow } from "./tmdb";

const MINUTE = 60_000, AT_ONCE = 20;
let next = 0;

/** Once a day, see what the actors and directors people follow are doing next. */
async function checkStars(): Promise<boolean> {
  const { data, error } = await adminClient().rpc("stale_stars", { p_limit: AT_ONCE });
  if (error) throw error;
  const saved = await fewAtATime(data as number[], 4, async (id) => {
    const star = await starNow(id).catch(() => null);
    if (!star) return false;
    const { error: failed } = await adminClient().rpc("refresh_star", { p_star: star });
    if (failed) throw failed;
    return true;
  });
  return saved.includes(true);
}

/** Keeps names and posters under TMDB's six months. Runs after a page has been answered, so nobody waits for it, and usually finds nothing to do. */
export async function freshen(): Promise<void> {
  // The browser tests talk to a pretend TMDB, which mustn't rewrite real titles.
  if (process.env.TMDB_API_URL || Date.now() < next) return;
  next = Date.now() + 10 * MINUTE;
  try {
    const { data, error } = await adminClient().rpc("stale_titles", { p_limit: AT_ONCE });
    if (error) throw error;
    const rows = data as Row[];
    const found = await lookAgain(rows, (r) => titleNow(r.type, r.id));
    if (found.length) {
      const { error: failed } = await adminClient().rpc("refresh_titles", { p_titles: found });
      if (failed) throw failed;
    }
    if ((await checkStars()) || found.length) next = Date.now() + MINUTE; // there may be more
  } catch (error) {
    console.error("freshen failed", error);
  }
}
