import "server-only";
import type { MediaType } from "./filters";
import { fewAtATime } from "./schedule";
import { adminClient, userClient } from "./supabase";
import { getTitle, TmdbError } from "./tmdb";
import type { Tally, YearRow } from "./year";

const AT_ONCE = 60;

export async function myYears(): Promise<{ year: number; titles: number }[]> {
  const { data, error } = await (await userClient()).rpc("my_years");
  if (error) throw error;
  return data as { year: number; titles: number }[];
}

type Who = { id: number; name: string; photo: string | null };
type Known = { type: MediaType; id: number; minutes: number | null; kinds: string[]; makers: string[] };
type Fact = Known & { countries?: string[]; directors?: Who[]; leads?: Who[] };
const who = ({ id, name, photo }: Who): Who => ({ id, name, photo });
async function look(r: Known): Promise<Fact | null> {
  try {
    const t = await getTitle(r.type, r.id);
    const minutes = r.type === "movie" ? t.runtime : t.episodeLength;
    return { type: r.type, id: r.id, minutes: minutes && minutes <= 6000 ? minutes : null, kinds: t.genres.map((g) => g.name), makers: t.madeBy.map((m) => m.name),
      countries: t.countries, directors: r.type === "movie" ? [...new Map(t.madeBy.map((m) => [m.id, who(m)])).values()] : [], leads: t.cast.slice(0, 10).map(who) };
  } catch (error) {
    // Gone from TMDB: remember that, so we don't ask again each time.
    return error instanceof TmdbError && error.kind === "missing" ? { type: r.type, id: r.id, minutes: r.minutes, kinds: r.kinds, makers: r.makers } : null;
  }
}

/** Looks a few titles up and keeps what it finds. */
async function learn(titles: Known[]): Promise<Fact[]> {
  const found = (await fewAtATime(titles.slice(0, AT_ONCE), 10, look)).filter((f) => f !== null);
  if (!found.length) return found;
  const { error } = await adminClient().rpc("save_facts", { p_facts: found });
  if (error) throw error;
  return found;
}

export type Favourite = Who & { count: number; rating: number | null };
export type AllTime = {
  films: number; shows: number; episodes: number; again: number; minutes: number; reviews: number; average: number | null; spread: number[];
  decades: { name: number; count: number }[]; countries: Tally[]; kinds: Tally[]; directors: Favourite[]; leads: Favourite[]; left: number;
};

/** Everything someone has ever marked, added up in the database. Looks up at most 60 new titles each time, like a year does. */
export async function myAllTime(): Promise<AllTime> {
  const db = await userClient();
  const read = async () => {
    const { data, error } = await db.rpc("my_all_time");
    if (error) throw error;
    return data as AllTime & { ask: Known[] };
  };
  const all = await read();
  if (!all.left) return all;
  const found = await learn(all.ask);
  // If TMDB isn't answering at all, show what we have instead of trying for ever.
  return found.length ? read() : { ...all, left: 0 };
}

/** Someone's year. Looks up at most 60 new titles each time; `left` says how many are still to come. */
export async function myYear(year: number): Promise<{ rows: YearRow[]; reviews: number; left: number }> {
  const { data, error } = await (await userClient()).rpc("my_year", { p_year: year });
  if (error) throw error;
  const { rows, reviews } = data as { rows: YearRow[]; reviews: number };
  const missing = [...new Map(rows.filter((r) => !r.known).map((r) => [`${r.type}:${r.id}`, r])).values()];
  const found = await learn(missing);
  if (found.length) {
    const by = new Map(found.map((f) => [`${f.type}:${f.id}`, f]));
    for (const r of rows) Object.assign(r, by.get(`${r.type}:${r.id}`));
  }
  // If TMDB isn't answering at all, show what we have instead of trying for ever.
  return { rows, reviews, left: found.length ? missing.length - found.length : 0 };
}
