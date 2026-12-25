import "server-only";
import { lookAgain, type Row } from "./fresh";
import { adminClient } from "./supabase";
import { titleNow } from "./tmdb";

const MINUTE = 60_000, AT_ONCE = 20;
let next = 0;

/** Keeps names and posters under TMDB's six months. Runs after a page has been answered, so nobody waits for it, and usually finds nothing to do. */
export async function freshen(): Promise<void> {
  // The browser tests talk to a pretend TMDB, which mustn't rewrite real titles.
  if (process.env.TMDB_API_URL || Date.now() < next) return;
  next = Date.now() + 10 * MINUTE;
  try {
    const { data, error } = await adminClient().rpc("stale_titles", { p_limit: AT_ONCE });
    if (error) throw error;
    const rows = data as Row[];
    if (!rows.length) return;
    const found = await lookAgain(rows, (r) => titleNow(r.type, r.id));
    if (found.length) {
      const { error: failed } = await adminClient().rpc("refresh_titles", { p_titles: found });
      if (failed) throw failed;
      next = Date.now() + MINUTE; // there may be more
    }
  } catch (error) {
    console.error("freshen failed", error);
  }
}
