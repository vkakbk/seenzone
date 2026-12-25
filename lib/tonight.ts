// The choices behind "What should I watch tonight?". No fetching here, so it can be tested on its own.
import type { MediaType, Params } from "./filters.ts";

type Mood = { key: string; name: string; movie: number[]; tv: number[] };
/** TMDB's genre numbers. An empty list means that kind has no such genre. */
export const MOODS: Mood[] = [
  { key: "laugh", name: "Make me laugh", movie: [35], tv: [35] },
  { key: "tense", name: "Edge of my seat", movie: [53, 80], tv: [80, 9648] },
  { key: "adventure", name: "A big adventure", movie: [12, 878, 14], tv: [10759, 10765] },
  { key: "moved", name: "Something moving", movie: [18, 10749], tv: [18] },
  { key: "scare", name: "Scare me", movie: [27], tv: [] },
  { key: "family", name: "All the family", movie: [10751], tv: [10751, 10762] },
  { key: "real", name: "A true story", movie: [99, 36], tv: [99] },
];
export const TIMES: Record<MediaType, { value: string; name: string }[]> = {
  movie: [{ value: "90", name: "Up to 1h 30m" }, { value: "120", name: "Up to 2 hours" }],
  tv: [{ value: "30", name: "Up to half an hour" }, { value: "60", name: "Up to an hour" }],
};

export type Ask = { type: MediaType; genres: number[]; mood: string; minutes: number | null; services: string[]; go: number };

const list = (v: Params[string]) => (Array.isArray(v) ? v : v ? [v] : []);
/** `go` is 0 until the form is sent. After that it counts how many times they've asked for something else. */
export function parseAsk(p: Params, saved: string[]): Ask {
  const type = p.type === "tv" ? "tv" : "movie", mood = MOODS.find((m) => m.key === p.mood && m[type].length), go = Number(p.go);
  return {
    type, mood: mood?.key ?? "", genres: mood?.[type] ?? [], minutes: Number(TIMES[type].find((t) => t.value === p.time)?.value) || null,
    services: p.go === undefined ? saved : cleanServices(list(p.on)), go: Number.isInteger(go) && go > 0 ? Math.min(go, 500) : 0,
  };
}
export const cleanServices = (ids: string[]) => [...new Set(ids.filter((s) => /^\d{1,5}$/.test(s)))].slice(0, 30);

export function askHref(a: Ask, go: number): string {
  const q = new URLSearchParams({ go: String(go) });
  if (a.type === "tv") q.set("type", "tv");
  if (a.mood) q.set("mood", a.mood);
  if (a.minutes) q.set("time", String(a.minutes));
  for (const s of a.services) q.append("on", s);
  return `/tonight?${q}`;
}

type Facts = { type: MediaType; genres: { id: number }[]; runtime: number | null; episodeLength: number | null; watch: Record<string, Partial<Record<string, unknown>>> };
/** The services in this country that have it at no extra cost: part of a subscription, or free. */
export function streams(t: Pick<Facts, "watch">, country: string): { provider_id: number; provider_name: string }[] {
  const here = t.watch[country] as Record<string, { provider_id: number; provider_name: string }[] | undefined> | undefined;
  return ["flatrate", "free", "ads"].flatMap((k) => here?.[k] ?? []);
}
export function fits(t: Facts, a: Ask, country: string): boolean {
  const length = t.type === "movie" ? t.runtime : t.episodeLength;
  return t.type === a.type && (!a.genres.length || t.genres.some((g) => a.genres.includes(g.id)))
    && (!a.minutes || (!!length && length <= a.minutes)) && (!a.services.length || streams(t, country).some((s) => a.services.includes(String(s.provider_id))));
}

/** The same order for the same number, so going back shows the same picks. */
export function shuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let n = (seed * 2654435761) >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i--) {
    n = (Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    const j = n % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
