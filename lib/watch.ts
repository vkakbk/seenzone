export type RawVideo = { site: string; type: string; key: string; name: string; official: boolean; iso_639_1: string; published_at: string };
export type Trailer = { key: string; name: string };

/** The best YouTube trailer: official ones first, then the film's own language, then English, then the newest. */
export function pickTrailer(videos: RawVideo[], language: string): Trailer | null {
  const score = (v: RawVideo) => (v.type === "Trailer" ? 100 : 0) + (v.official ? 50 : 0) + (v.iso_639_1 === language ? 20 : v.iso_639_1 === "en" ? 10 : 0);
  const [best] = videos
    .filter((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser") && /^[\w-]{6,20}$/.test(v.key))
    .sort((a, b) => score(b) - score(a) || (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  return best ? { key: best.key, name: best.name } : null;
}

type RawService = { provider_id: number; provider_name: string; logo_path: string | null };
export type RawPlace = { link: string } & Partial<Record<"flatrate" | "free" | "ads" | "rent" | "buy", RawService[]>>;
export type Service = { id: number; name: string; logo: string | null; href: string; direct: boolean };
export type WatchGroup = { label: string; services: Service[] };

const web = (url?: string | null) => {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
};
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** True when a title's official page is on this service, such as netflix.com for Netflix. */
export function isPageOn(service: string, homepage?: string | null): boolean {
  const host = web(homepage)?.hostname.replace(/^www\./, "");
  if (!host) return false;
  if (host === "tv.apple.com") return plain(service) === "appletv";
  const site = plain(host.split(".").slice(-2)[0]);
  return site.length > 4 && plain(service).includes(site);
}

export const officialSite = (homepage?: string | null) => web(homepage)?.href ?? null;

/** Where to watch in one country. TMDB gives one page per country, not a link per service, so that is the fallback. */
export function watchGroups(place: RawPlace | undefined, homepage?: string | null): WatchGroup[] {
  const page = web(place?.link)?.href;
  if (!place || !page) return [];
  const free = [...(place.free ?? []), ...(place.ads ?? [])].filter((s, i, all) => all.findIndex((o) => o.provider_id === s.provider_id) === i);
  return ([["Stream", place.flatrate], ["Free", free], ["Rent", place.rent], ["Buy", place.buy]] as const).flatMap(([label, list]) =>
    list?.length ? [{ label, services: list.map((s) => {
      const direct = label === "Stream" && isPageOn(s.provider_name, homepage);
      return { id: s.provider_id, name: s.provider_name, logo: s.logo_path, direct, href: direct ? officialSite(homepage)! : page };
    }) }] : []);
}
