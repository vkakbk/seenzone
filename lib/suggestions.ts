import "server-only";
import { io } from "next/cache";
import type { MediaType } from "./filters";
import { myWants } from "./profiles";
import { fewAtATime } from "./schedule";
import { seenAmong } from "./seen";
import { rank, todays, type Seed } from "./suggest";
import { getViewer, userClient } from "./supabase";
import { getTitle, type Card } from "./tmdb";

type Like = { media_type: MediaType; tmdb_id: number; name: string; weight: number };
const key = (c: { type: string; id: number }) => `${c.type}:${c.id}`;

async function likes(limit: number): Promise<Like[]> {
  if (!(await getViewer())) return [];
  const { data, error } = await (await userClient()).rpc("my_likes", { p_limit: limit });
  if (error) throw error;
  return data as Like[];
}
const seedsFor = async (list: Like[]): Promise<Seed[]> => (await fewAtATime(list, 6, async (l) => ({
  name: l.name, weight: l.weight, similar: await getTitle(l.media_type, l.tmdb_id).then((t) => t.similar).catch(() => []),
}))).filter((s) => s.similar.length);

/** Leaves out what you've seen, already want, or turned down. */
async function known(cards: Card[]): Promise<Set<string>> {
  const db = await userClient();
  const [seen, wants, skips] = await Promise.all([seenAmong(cards), myWants(), db.rpc("my_skips")]);
  if (skips.error) throw skips.error;
  return new Set([...seen.keys(), ...(wants ?? []), ...(skips.data as { media_type: string; tmdb_id: number }[]).map((s) => `${s.media_type}:${s.tmdb_id}`)]);
}

/** One row for the home page. */
export async function becauseYouLiked(): Promise<{ name: string; cards: Card[] } | null> {
  const list = await likes(12);
  if (!list.length) return null;
  await io();
  const start = list.indexOf(todays(list, new Date())!);
  // If today's pick has nothing left to offer, move along.
  for (const like of [...list.slice(start), ...list.slice(0, start)].slice(0, 4)) {
    const [seed] = await seedsFor([like]);
    if (!seed) continue;
    const out = await known(seed.similar), cards = seed.similar.filter((c) => !out.has(key(c)));
    if (cards.length >= 1) return { name: seed.name, cards };
  }
  return null;
}

export async function forYou(limit: number): Promise<Card[]> {
  const seeds = await seedsFor(await likes(24));
  return rank(seeds, await known(seeds.flatMap((s) => s.similar)), limit);
}
