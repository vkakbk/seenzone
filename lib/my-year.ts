import "server-only";
import type { MediaType } from "./filters";
import { fewAtATime } from "./schedule";
import { adminClient, userClient } from "./supabase";
import { getTitle, TmdbError } from "./tmdb";
import type { YearRow } from "./year";

const AT_ONCE = 60;

export async function myYears(): Promise<{ year: number; titles: number }[]> {
  const { data, error } = await (await userClient()).rpc("my_years");
  if (error) throw error;
  return data as { year: number; titles: number }[];
}

type Fact = { type: MediaType; id: number; minutes: number | null; kinds: string[]; makers: string[] };
async function look(r: YearRow): Promise<Fact | null> {
  try {
    const t = await getTitle(r.type, r.id);
    const minutes = r.type === "movie" ? t.runtime : t.episodeLength;
    return { type: r.type, id: r.id, minutes: minutes && minutes <= 6000 ? minutes : null, kinds: t.genres.map((g) => g.name), makers: t.madeBy.map((m) => m.name) };
  } catch (error) {
    // Gone from TMDB: remember that, so we don't ask again each time.
    return error instanceof TmdbError && error.kind === "missing" ? { type: r.type, id: r.id, minutes: r.minutes, kinds: r.kinds, makers: r.makers } : null;
  }
}

/** Someone's year. Looks up at most 60 new titles each time; `left` says how many are still to come. */
export async function myYear(year: number): Promise<{ rows: YearRow[]; reviews: number; left: number }> {
  const { data, error } = await (await userClient()).rpc("my_year", { p_year: year });
  if (error) throw error;
  const { rows, reviews } = data as { rows: YearRow[]; reviews: number };
  const missing = [...new Map(rows.filter((r) => !r.known).map((r) => [`${r.type}:${r.id}`, r])).values()];
  const found = (await fewAtATime(missing.slice(0, AT_ONCE), 10, look)).filter((f) => f !== null);
  if (found.length) {
    const { error: failed } = await adminClient().rpc("save_facts", { p_facts: found });
    if (failed) throw failed;
    const by = new Map(found.map((f) => [`${f.type}:${f.id}`, f]));
    for (const r of rows) Object.assign(r, by.get(`${r.type}:${r.id}`));
  }
  // If TMDB isn't answering at all, show what we have instead of trying for ever.
  return { rows, reviews, left: found.length ? missing.length - found.length : 0 };
}
