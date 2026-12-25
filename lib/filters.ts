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
  sort: Sort;
  page: number;
};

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
  const sort = one(params.sort);
  return {
    // Region means "in cinemas there", so it only applies to films and sets its own dates.
    type: !region && one(params.type) === "tv" ? "tv" : "movie",
    region,
    country: match(one(params.country), /^[A-Z]{2}$/),
    language: match(one(params.language), /^[a-z]{2}$/),
    genre: match(one(params.genre), /^\d{1,6}$/),
    rating: match(one(params.rating), /^[5-9]$/),
    year: region ? undefined : match(one(params.year), /^(18|19|20)\d\d$/),
    sort: sort === "latest" || sort === "top" ? sort : "hot",
    page: parsePage(params),
  };
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Turns filters into a TMDB "discover" query. */
export function discoverQuery(f: Filters, now: Date): Record<string, string> {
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
  for (const k of ["region", "country", "language", "genre", "rating", "year"] as const) if (f[k]) q.set(k, f[k]);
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
