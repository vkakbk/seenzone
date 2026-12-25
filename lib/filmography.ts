import type { MediaType } from "./filters";
import type { Card } from "./tmdb";

export type RawCredit = {
  id: number; media_type?: string; title?: string; name?: string; poster_path: string | null; release_date?: string; first_air_date?: string;
  vote_average?: number; vote_count?: number; adult?: boolean; softcore?: boolean; genre_ids?: number[]; character?: string; department?: string; job?: string;
};
export type Work = Card & { date: string; votes: number };
export type WorkGroup = { slug: string; name: string; works: Work[] };

const AS_SELF = /^(self|himself|herself|themselves)\b/i;
// Talk shows, news and reality TV: fine in the full list, but not what anyone is known for.
const CHAT = new Set([10763, 10764, 10767]);
const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "-");

/** Newest first. Anything without a date is still being made, so it leads. */
const newest = (a: Work, b: Work) => (b.date || "9999").localeCompare(a.date || "9999") || b.votes - a.votes;

/** Everything a person worked on, by kind of work, with all their jobs on one title together. */
export function worksOf(cast: RawCredit[], crew: RawCredit[], mainly: string): { groups: WorkGroup[]; knownFor: Work[]; all: Work[]; /** Without chat shows, appearances as themselves and thank-yous */ real: Work[] } {
  const groups = new Map<string, Map<string, { raw: RawCredit; roles: Set<string> }>>();
  const add = (group: string, raw: RawCredit, role: string) => {
    if (raw.adult || raw.softcore || (raw.media_type !== "movie" && raw.media_type !== "tv")) return;
    const works = groups.get(group) ?? groups.set(group, new Map()).get(group)!;
    const key = `${raw.media_type}:${raw.id}`;
    const entry = works.get(key) ?? works.set(key, { raw, roles: new Set() }).get(key)!;
    if (role) entry.roles.add(role);
  };
  for (const c of cast) add(AS_SELF.test(c.character ?? "") ? "As themselves" : "Acting", c, c.character ?? "");
  for (const c of crew) add(c.department || "Crew", c, c.job ?? "");

  const toWork = ({ raw, roles }: { raw: RawCredit; roles: Set<string> }): Work => {
    const date = raw.release_date || raw.first_air_date || "";
    return {
      type: raw.media_type as MediaType, id: raw.id, name: raw.title || raw.name || "Untitled", poster: raw.poster_path, backdrop: null,
      year: Number(date.slice(0, 4)) || null, rating: raw.vote_count ? (raw.vote_average ?? null) : null, note: [...roles].join(", "), date, votes: raw.vote_count ?? 0,
    };
  };
  const rank = (name: string) => (name === mainly ? 0 : name === "As themselves" ? 2 : 1);
  const list = [...groups].map(([name, works]) => ({ slug: slug(name), name, works: [...works.values()].map(toWork).sort(newest) }))
    .sort((a, b) => rank(a.name) - rank(b.name) || b.works.length - a.works.length);

  const chat = new Set([...cast, ...crew].filter((c) => c.genre_ids?.some((g) => CHAT.has(g))).map((c) => `${c.media_type}:${c.id}`));
  const main = list.find((g) => g.name === mainly) ?? list[0];
  const all = new Map(list.flatMap((g) => g.works.map((w) => [`${w.type}:${w.id}`, w])));
  const own = new Set(list.filter((g) => g.name !== "As themselves" && g.name !== "Thanks").flatMap((g) => g.works.map((w) => `${w.type}:${w.id}`)));
  return {
    groups: list, all: [...all.values()], real: [...all].filter(([key]) => own.has(key) && !chat.has(key)).map(([, w]) => w),
    knownFor: [...(main?.works ?? [])].filter((w) => w.votes >= 50 && !chat.has(`${w.type}:${w.id}`)).sort((a, b) => b.votes - a.votes).slice(0, 10),
  };
}

/** Full years between two dates. */
export function ageAt(born: string, on: string): number {
  return Number(on.slice(0, 4)) - Number(born.slice(0, 4)) - (on.slice(5, 10) < born.slice(5, 10) ? 1 : 0);
}
