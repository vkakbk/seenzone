export type MediaType = "movie" | "tv";
export type Sort = "hot" | "latest" | "top";

export type Filters = {
  type: MediaType;
  region?: string;
  country?: string;
  language?: string;
  genre?: string;
  rating?: string;
  year?: string;
  on?: string; // a streaming service, or "mine"
  time?: string; // minutes at most, or "150up"
  hide?: boolean; // leave out what I've seen
  sort: Sort;
  page: number;
};

/** Lengths on offer. For shows it's the length of an episode. */
export const LENGTHS: Record<MediaType, { value: string; label: string }[]> = {
  movie: [{ value: "90", label: "Up to 1h 30m" }, { value: "120", label: "Up to 2 hours" }, { value: "150up", label: "2h 30m or more" }],
  tv: [{ value: "30", label: "Up to half an hour" }, { value: "60", label: "Up to an hour" }],
};
/** The visitor's country and their own services, for the "streaming on" filter. */
export type Watching = { country: string; mine: string[] };

export type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const match = (v: string, shape: RegExp) => (shape.test(v) ? v : undefined);

export function parsePage(params: Params): number {
  const n = Number(one(params.page));
  return Number.isInteger(n) && n > 0 ? Math.min(n, 500) : 1; // TMDB stops at page 500
}

/** Reads filters from the address bar. Anything malformed is ignored. */
export function parseFilters(params: Params): Filters {
  const region = match(one(params.region), /^[A-Z]{2}$/);
  const sort = one(params.sort), type = !region && one(params.type) === "tv" ? "tv" : "movie";
  return {
    // Region means "in cinemas there", so it only applies to films and sets its own dates.
    type,
    region,
    country: match(one(params.country), /^[A-Z]{2}$/),
    language: match(one(params.language), /^[a-z]{2}$/),
    genre: match(one(params.genre), /^\d{1,6}$/),
    rating: match(one(params.rating), /^[5-9]$/),
    year: region ? undefined : match(one(params.year), /^(18|19|20)\d\d$/),
    on: region ? undefined : match(one(params.on), /^(mine|\d{1,5})$/),
    time: LENGTHS[type].find((l) => l.value === one(params.time))?.value,
    hide: one(params.hide) === "seen" || undefined,
    sort: sort === "latest" || sort === "top" ? sort : "hot",
    page: parsePage(params),
  };
}

/** Part of a subscription or free, not to rent or buy. */
export const onServices = (ids: string[], country: string) => ({ watch_region: country, with_watch_providers: ids.join("|"), with_watch_monetization_types: "flatrate|free|ads" });
/** TMDB gives 0 for an unknown length, so short films and unknowns are left out. */
export const lasting = (time: string, type: MediaType): Record<string, string> =>
  time.endsWith("up") ? { "with_runtime.gte": time.slice(0, -2) } : { "with_runtime.gte": type === "movie" ? "40" : "1", "with_runtime.lte": time };

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Turns filters into a TMDB "discover" query. */
export function discoverQuery(f: Filters, now: Date, watching?: Watching): Record<string, string> {
  const film = f.type === "movie";
  const today = day(now);
  const q: Record<string, string> = { include_adult: "false", page: String(f.page) };

  q.sort_by =
    f.sort === "top" ? "vote_average.desc"
    : f.sort === "latest" ? (film ? "primary_release_date.desc" : "first_air_date.desc")
    : "popularity.desc";

  if (f.region) {
    q.region = f.region;
    q.with_release_type = "2|3"; // cinema releases
    q["release_date.gte"] = day(new Date(now.getTime() - 60 * 86_400_000));
    q["release_date.lte"] = today;
  } else {
    if (f.year) q[film ? "primary_release_year" : "first_air_date_year"] = f.year;
    if (f.sort === "latest") q[film ? "primary_release_date.lte" : "first_air_date.lte"] = today;
  }
  if (f.country) q.with_origin_country = f.country;
  if (f.language) q.with_original_language = f.language;
  if (f.genre) q.with_genres = f.genre;
  if (f.rating) q["vote_average.gte"] = f.rating;
  const services = f.on === "mine" ? watching?.mine : f.on ? [f.on] : [];
  if (services?.length && watching) Object.assign(q, onServices(services, watching.country));
  if (f.time) Object.assign(q, lasting(f.time, f.type));
  // Without a floor, a few 10/10 votes beat everything. Smaller film industries get a lower one.
  const narrowed = f.country || f.language;
  if (f.sort === "top") q["vote_count.gte"] = f.region ? "10" : narrowed ? "50" : film ? "1000" : "500";
  else if (f.rating) q["vote_count.gte"] = "10";
  return q;
}

/** The address for the same filters on another page. */
export function browseHref(f: Filters, page: number): string {
  const q = new URLSearchParams();
  if (f.type === "tv") q.set("type", "tv");
  for (const k of ["region", "country", "language", "genre", "rating", "year", "on", "time"] as const) if (f[k]) q.set(k, f[k]);
  if (f.hide) q.set("hide", "seen");
  if (f.sort !== "hot") q.set("sort", f.sort);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/browse?${s}` : "/browse";
}

/** Only allow returning to a page on this site. */
export function safeNext(v: unknown): string {
  return typeof v === "string" && /^\/(?![/\\])[^\\\s]*$/.test(v) ? v : "/";
}

/** Released, allowing a day for time zones. Unknown dates count as not out. */
export function isOut(date: string | null | undefined, now: Date): boolean {
  return !!date && date <= day(new Date(now.getTime() + 86_400_000));
}
