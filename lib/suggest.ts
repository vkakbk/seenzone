// Ranks TMDB's "similar" lists for everything someone likes into one list.
import type { Card } from "./tmdb";

export type Seed = { name: string; weight: number; similar: Card[] };
const key = (c: { type: string; id: number }) => `${c.type}:${c.id}`;

/** Titles that several favourites point to come first. Each says why it's there. */
export function rank(seeds: Seed[], leaveOut: Set<string>, limit: number): Card[] {
  const found = new Map<string, { card: Card; score: number; why: string[] }>();
  for (const s of seeds) s.similar.forEach((card, i) => {
    if (leaveOut.has(key(card))) return;
    const x = found.get(key(card)) ?? { card, score: 0, why: [] };
    x.score += s.weight / (i + 6);
    x.why.push(s.name);
    found.set(key(card), x);
  });
  return [...found.values()]
    .map((x) => ({ ...x, score: x.score * (0.6 + (x.card.rating ?? 5) / 12) }))
    .sort((a, b) => b.score - a.score || a.card.id - b.card.id).slice(0, limit)
    .map(({ card, why }) => ({ ...card, note: `Because of ${why.slice(0, 2).join(" and ")}` }));
}

/** A different favourite each day, the same one all day. */
export const todays = <T>(list: T[], now: Date): T | undefined => list[Math.floor(now.getTime() / 86_400_000) % list.length];
