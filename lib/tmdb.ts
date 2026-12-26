import "server-only";
import { io } from "next/cache";
import { castOf, crewOf, type Person, type RawPerson } from "./credits";
import { worksOf, type RawCredit } from "./filmography";
import { bestMatch } from "./match";
import { report } from "./report";
import { inOrder, seriesName } from "./series";
import { officialSite, pickTrailer, type RawPlace, type RawVideo } from "./watch";
import { discoverQuery, lasting, onServices, type Filters, type MediaType, type Watching } from "./filters";
import type { Ask } from "./tonight";

export class TmdbError extends Error {
  constructor(readonly kind: "no-key" | "bad-key" | "missing" | "down") {
    super(`TMDB: ${kind}`);
  }
}

export type Card = { type: MediaType; id: number; name: string; poster: string | null; backdrop: string | null; year: number | null; rating: number | null; note?: string };
export type CardPage = { cards: Card[]; page: number; pages: number; total: number };
export type Option = { value: string; label: string };

type RawCard = {
  id: number; media_type?: string; title?: string; name?: string; poster_path: string | null; backdrop_path?: string | null;
  release_date?: string; first_air_date?: string; vote_average?: number; vote_count?: number; adult?: boolean; softcore?: boolean;
  profile_path?: string | null; known_for_department?: string; known_for?: RawCard[];
};
type RawPage = { results: RawCard[]; page: number; total_pages: number; total_results: number };

type Credits = { cast: RawPerson[]; crew: RawPerson[] };
type RawDetails = RawCard & {
  overview: string; tagline?: string; status?: string; runtime?: number | null; episode_run_time?: number[]; last_episode_to_air?: { runtime: number | null } | null; original_language: string;
  genres: { id: number; name: string }[];
  origin_country?: string[];
  spoken_languages?: { iso_639_1: string; english_name: string }[];
  homepage?: string | null;
  credits?: Credits; aggregate_credits?: Credits;
  videos?: { results: RawVideo[] };
  "watch/providers"?: { results: Record<string, RawPlace> };
  recommendations?: { results: RawCard[] };
  belongs_to_collection?: { id: number; name: string } | null;
  created_by?: { id: number; name: string; profile_path?: string | null }[];
  seasons?: { season_number: number; name: string; episode_count: number }[];
};
type RawSeason = { episodes: { episode_number: number; name: string; overview: string; air_date: string | null; runtime: number | null }[] };

const HOUR = 3600;
// Without this TMDB only lists English trailers.
const TRAILER_LANGUAGES = "en,hi,te,ta,ml,kn,bn,mr,pa,ko,ja,zh,cn,es,fr,de,it,pt,ru,tr,ar,th,id,sv,da,no,pl,nl,fa,null";

/** Pages deal with these politely, so without a report nobody would know. */
function broken(kind: "bad-key" | "down", words: string): TmdbError {
  report("TMDB", new Error(words));
  return new TmdbError(kind);
}

/** Some networks drop the first connection to TMDB, so a failed one gets two more tries. */
async function fetchWithRetry(url: string, token: string, revalidate: number): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        ...(revalidate ? { cache: "force-cache", next: { revalidate } } : { cache: "no-store" }),
        // Without its own signal, a retry would be handed the first failure again.
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      if (attempt === 3) throw broken("down", "no answer after 3 tries");
      await new Promise((done) => setTimeout(done, 200 * attempt));
    }
  }
}

async function tmdb<T>(path: string, query: Record<string, string> = {}, revalidate = HOUR): Promise<T> {
  const token = process.env.TMDB_ACCESS_TOKEN;
  if (!token) throw new TmdbError("no-key");
  const url = `${process.env.TMDB_API_URL || "https://api.themoviedb.org/3"}${path}?${new URLSearchParams(query)}`;
  const res = await fetchWithRetry(url, token, revalidate);
  if (res.status === 401) throw broken("bad-key", "TMDB refused our key");
  if (res.status === 404) throw new TmdbError("missing");
  if (!res.ok) throw broken("down", `TMDB answered ${res.status}`);
  return res.json() as Promise<T>;
}

const yearOf = (d?: string) => (d ? Number(d.slice(0, 4)) || null : null);

function toCard(raw: RawCard, type: MediaType): Card {
  return {
    type, id: raw.id, name: raw.title || raw.name || "Untitled", poster: raw.poster_path, backdrop: raw.backdrop_path ?? null,
    year: yearOf(raw.release_date || raw.first_air_date),
    rating: raw.vote_count ? (raw.vote_average ?? null) : null,
  };
}

const toPage = (raw: RawPage, cards: Card[]): CardPage => ({
  cards, page: raw.page, pages: Math.min(raw.total_pages, 500), total: raw.total_results,
});

export async function browse(filters: Filters, watching?: Watching): Promise<CardPage> {
  await io(); // "today" must be the visitor's today, not the build's
  const raw = await tmdb<RawPage>(`/discover/${filters.type}`, discoverQuery(filters, new Date(), watching));
  return toPage(raw, raw.results.map((r) => toCard(r, filters.type)));
}

const TOGETHER = 3;
/** Three TMDB pages at a time, minus what's been seen, so a page never comes out nearly empty. */
export async function browseUnseen(filters: Filters, watching: Watching, seenOf: (cards: Card[]) => Promise<Map<string, number>>): Promise<CardPage> {
  const start = (filters.page - 1) * TOGETHER + 1;
  const first = await browse({ ...filters, page: Math.min(start, 500) }, watching);
  const rest = await Promise.all([1, 2].filter((n) => start + n <= first.pages).map((n) => browse({ ...filters, page: start + n }, watching)));
  const cards = [...new Map([first, ...rest].flatMap((p) => p.cards).map((c) => [`${c.type}:${c.id}`, c])).values()], seen = await seenOf(cards);
  return { cards: cards.filter((c) => !seen.has(`${c.type}:${c.id}`)), page: filters.page, pages: Math.ceil(first.pages / TOGETHER), total: first.total };
}

/** Popular titles that enough people rate well, for "What should I watch tonight?". */
export async function discoverTonight(ask: Ask, country: string, now: Date): Promise<Card[]> {
  const film = ask.type === "movie", get = (page: number) => tmdb<RawPage>(`/discover/${ask.type}`, {
    include_adult: "false", sort_by: "popularity.desc", "vote_average.gte": "6.8", "vote_count.gte": film ? "200" : "80", page: String(page),
    [film ? "primary_release_date.lte" : "first_air_date.lte"]: now.toISOString().slice(0, 10),
    ...(ask.genres.length && { with_genres: ask.genres.join("|") }), ...(ask.minutes && lasting(String(ask.minutes), ask.type)), ...(ask.services.length && onServices(ask.services, country)),
  }, 6 * HOUR);
  const first = await get(1), page = 1 + ((ask.go - 1) % Math.min(first.total_pages || 1, 8));
  return (page === 1 ? first : await get(page)).results.map((r) => toCard(r, ask.type));
}

/** Films most people have heard of: half from everywhere, half from one country. For the welcome page. */
export async function wellKnown(country: string): Promise<Card[]> {
  const get = (extra: Record<string, string>) => tmdb<RawPage>("/discover/movie", { include_adult: "false", sort_by: "vote_count.desc", ...extra }, 24 * HOUR).then((r) => r.results.map((c) => toCard(c, "movie")));
  const [all, more, near] = await Promise.all([get({}), get({ page: "2" }), get({ with_origin_country: country })]);
  const mixed = [...all, ...more].flatMap((c, i) => [c, near[i]]).filter((c) => c !== undefined);
  return [...new Map(mixed.map((c) => [c.id, c])).values()].slice(0, 36);
}

type RawService = { provider_id: number; provider_name: string; logo_path: string | null; display_priorities?: Record<string, number> };
export type StreamingService = { id: string; name: string; logo: string | null };
/** The main streaming services in a country, biggest first. Shops, channels inside other services and doubles are left out. */
export async function streamingServices(country: string): Promise<StreamingService[]> {
  const raw = await tmdb<{ results: RawService[] }>("/watch/providers/movie", { watch_region: country }, 24 * HOUR);
  return raw.results.filter((s) => !/channel|with ads|justwatch|store|kids|google play|amazon video$/i.test(s.provider_name))
    .sort((a, b) => (a.display_priorities?.[country] ?? 999) - (b.display_priorities?.[country] ?? 999)).slice(0, 20)
    .map((s) => ({ id: String(s.provider_id), name: s.provider_name, logo: s.logo_path }));
}

export type SearchHit = { kind: "title"; card: Card } | { kind: "person"; person: Person };

/** Titles and people together in TMDB's order, and the titles on their own. */
export async function search(query: string, page: number): Promise<CardPage & { all: SearchHit[] }> {
  const raw = await tmdb<RawPage>("/search/multi", { query, page: String(page), include_adult: "false" });
  const all = raw.results.flatMap((r): SearchHit[] => {
    if (r.adult || r.softcore) return [];
    if (r.media_type === "movie" || r.media_type === "tv") return [{ kind: "title", card: toCard(r, r.media_type) }];
    const role = (r.known_for ?? []).filter((k) => !k.adult && !k.softcore).slice(0, 2).map((k) => k.title || k.name).join(", ");
    return r.media_type === "person" ? [{ kind: "person", person: { id: r.id, name: r.name ?? "", photo: r.profile_path ?? null, role: role || r.known_for_department || "", episodes: null } }] : [];
  });
  return { ...toPage(raw, all.flatMap((h) => (h.kind === "title" ? [h.card] : []))), all };
}

/** The film with this name and year, for bringing in a list from another site. */
export async function findFilm(name: string, year: number | null): Promise<{ card: Card; released: string | null; sure: boolean } | null> {
  type Hit = RawCard & { original_title?: string };
  const look = async (extra: Record<string, string>) => {
    const raw = await tmdb<{ results: Hit[] }>("/search/movie", { query: name, include_adult: "false", ...extra }, 24 * HOUR);
    return bestMatch(name, year, raw.results.filter((r) => !r.adult && !r.softcore));
  };
  let found = await look(year ? { year: String(year) } : {});
  // The two sites can disagree on the year.
  if (!found?.sure && year) found = (await look({})) ?? found;
  return found && { card: toCard(found.hit, "movie"), released: found.hit.release_date || null, sure: found.sure };
}

type RawFind = { movie_results: RawCard[]; tv_results: RawCard[]; tv_episode_results: { show_id: number; season_number: number; episode_number: number; air_date: string | null }[] };
export async function findImdb(id: string) {
  const raw = await tmdb<RawFind>(`/find/${id}`, { external_source: "imdb_id" }, 24 * HOUR);
  const film = raw.movie_results[0], show = raw.tv_results[0], ep = raw.tv_episode_results?.[0];
  if (film?.adult || show?.adult) return null;
  if (film) return { kind: "title" as const, card: toCard(film, "movie"), released: film.release_date || null };
  if (show) return { kind: "title" as const, card: toCard(show, "tv"), released: show.first_air_date || null };
  return ep ? { kind: "episode" as const, show: ep.show_id, season: ep.season_number, episode: ep.episode_number, airDate: ep.air_date } : null;
}

/** What the whole world is looking at. */
export async function trending(kind: MediaType | "all", window: "day" | "week"): Promise<Card[]> {
  const raw = await tmdb<RawPage>(`/trending/${kind}/${window}`);
  return raw.results.flatMap((r) => (!r.adult && (r.media_type === "movie" || r.media_type === "tv") ? [toCard(r, r.media_type)] : []));
}

/** Straight from TMDB, never from a saved answer. Null when it doesn't have the title any more. */
export async function titleNow(type: MediaType, id: number): Promise<Card | null> {
  try {
    const raw = await tmdb<RawCard>(`/${type}/${id}`, {}, 0);
    return raw.adult ? null : toCard(raw, type);
  } catch (error) {
    if (error instanceof TmdbError && error.kind === "missing") return null;
    throw error;
  }
}

export async function getTitle(type: MediaType, id: number) {
  const raw = await tmdb<RawDetails>(`/${type}/${id}`, {
    append_to_response: `${type === "tv" ? "aggregate_credits" : "credits"},videos,watch/providers,recommendations`,
    include_video_language: TRAILER_LANGUAGES,
  }, 6 * HOUR);
  if (raw.adult) throw new TmdbError("missing");
  const credits = raw.aggregate_credits ?? raw.credits;
  return {
    ...toCard(raw, type),
    released: (type === "movie" ? raw.release_date : raw.first_air_date) || null,
    overview: raw.overview, tagline: raw.tagline || null, runtime: raw.runtime || null, episodeLength: raw.episode_run_time?.[0] || raw.last_episode_to_air?.runtime || null,
    genres: raw.genres, language: raw.original_language, countries: raw.origin_country ?? [],
    madeBy: type === "movie"
      ? (raw.credits?.crew ?? []).filter((c) => c.job === "Director").map(({ id, name, profile_path }) => ({ id, name, photo: profile_path }))
      : (raw.created_by ?? []).map(({ id, name, profile_path }) => ({ id, name, photo: profile_path ?? null })),
    cast: castOf(credits?.cast ?? []), crew: crewOf(credits?.crew ?? []),
    trailer: pickTrailer(raw.videos?.results ?? [], raw.original_language),
    watch: raw["watch/providers"]?.results ?? {}, homepage: officialSite(raw.homepage),
    similar: (raw.recommendations?.results ?? []).filter((r) => !r.adult).slice(0, 14).map((r) => toCard(r, type)),
    series: raw.belongs_to_collection?.id ?? null,
    seasons: (raw.seasons ?? []).filter((s) => s.episode_count > 0)
      .map((s) => ({ number: s.season_number, name: s.name, episodes: s.episode_count })),
  };
}

/** Every film in a series, oldest first. */
export async function getSeries(id: number) {
  const raw = await tmdb<{ id: number; name: string; overview?: string; parts: RawCard[] }>(`/collection/${id}`, {}, 6 * HOUR);
  const parts = inOrder(raw.parts.filter((r) => !r.adult && !r.softcore).map((r) => ({ ...toCard(r, "movie"), released: r.release_date || null })));
  if (!parts.length) throw new TmdbError("missing");
  return { id: raw.id, name: seriesName(raw.name), overview: raw.overview ?? "", parts };
}

type RawFullPerson = {
  id: number; name: string; adult?: boolean; biography?: string; birthday?: string | null; deathday?: string | null; place_of_birth?: string | null;
  profile_path: string | null; known_for_department?: string; combined_credits?: { cast: RawCredit[]; crew: RawCredit[] };
};

/** `now` skips saved answers. */
export async function getPerson(id: number, now = false) {
  const raw = await tmdb<RawFullPerson>(`/person/${id}`, { append_to_response: "combined_credits" }, now ? 0 : 6 * HOUR);
  if (raw.adult) throw new TmdbError("missing");
  const mainly = raw.known_for_department ?? "";
  return {
    id: raw.id, name: raw.name, photo: raw.profile_path, mainly, biography: raw.biography ?? "",
    born: raw.birthday || null, died: raw.deathday || null, from: raw.place_of_birth || null,
    ...worksOf(raw.combined_credits?.cast ?? [], raw.combined_credits?.crew ?? [], mainly),
  };
}

export async function getSeason(id: number, season: number) {
  const raw = await tmdb<RawSeason>(`/tv/${id}/season/${season}`, {}, 6 * HOUR);
  return raw.episodes.map((e) => ({
    number: e.episode_number, name: e.name, overview: e.overview, airDate: e.air_date || null, runtime: e.runtime,
  }));
}

const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, "en");

export async function filterOptions() {
  const DAY = 24 * HOUR;
  const [film, tv, languages, countries] = await Promise.all([
    tmdb<{ genres: { id: number; name: string }[] }>("/genre/movie/list", {}, DAY),
    tmdb<{ genres: { id: number; name: string }[] }>("/genre/tv/list", {}, DAY),
    tmdb<{ iso_639_1: string; english_name: string }[]>("/configuration/languages", {}, DAY),
    tmdb<{ iso_3166_1: string; english_name: string }[]>("/configuration/countries", {}, DAY),
  ]);
  const genres = (g: { id: number; name: string }[]) => g.map((x) => ({ value: String(x.id), label: x.name })).sort(byLabel);
  return {
    genres: { movie: genres(film.genres), tv: genres(tv.genres) },
    languages: languages.filter((l) => l.iso_639_1 !== "xx").map((l) => ({ value: l.iso_639_1, label: l.english_name })).sort(byLabel),
    countries: countries.map((c) => ({ value: c.iso_3166_1, label: c.english_name })).sort(byLabel),
  };
}
export type FilterOptions = Awaited<ReturnType<typeof filterOptions>>;
