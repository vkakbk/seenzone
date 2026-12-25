// Deciding what to save after looking titles up again. No fetching here, so it can be tested on its own.
import type { MediaType } from "./filters.ts";
import { fewAtATime } from "./schedule.ts";

export type Row = { type: MediaType; id: number };
export type Fresh = Row & ({ gone: true } | { gone: false; name: string; poster: string | null; year: number | null });

/** Titles TMDB couldn't answer for are left out, so they're tried again later. Only a clear "no such title" counts as gone. */
export async function lookAgain(rows: Row[], look: (r: Row) => Promise<{ name: string; poster: string | null; year: number | null } | null>): Promise<Fresh[]> {
  const found = await fewAtATime(rows, 4, async (r): Promise<Fresh | null> => {
    try {
      const t = await look(r);
      return t ? { ...r, gone: false, name: t.name, poster: t.poster, year: t.year } : { ...r, gone: true };
    } catch { return null; }
  });
  return found.filter((f) => f !== null);
}
