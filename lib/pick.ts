import "server-only";
import { io } from "next/cache";
import { isOut } from "./filters";
import { browseOnly } from "./env";
import { myWants } from "./profiles";
import { fewAtATime } from "./schedule";
import { forYou, known } from "./suggestions";
import { getViewer } from "./supabase";
import { discoverTonight, getTitle, type Card } from "./tmdb";
import { fits, shuffle, streams, type Ask } from "./tonight";

const SHOWN = 6, LOOKS = 30; // titles looked up on TMDB for each source, so a long want list doesn't mean hundreds
type Full = Awaited<ReturnType<typeof getTitle>>;
export type Pick = { title: Full; why: string; where: string[] };

/** Things you've said you want first, then suggestions from what you like, then well-liked titles in general. */
export async function pickTonight(ask: Ask, country: string): Promise<Pick[]> {
  await io();
  const now = new Date(), out: Pick[] = [], had = new Set<string>();
  const consider = async (cards: { type: Card["type"]; id: number; why: string }[]) => {
    const fresh = cards.filter((c) => !had.has(`${c.type}:${c.id}`)).slice(0, LOOKS);
    const looked = await fewAtATime(fresh, 10, async (c) => ({ c, t: await getTitle(c.type, c.id).catch(() => null) }));
    for (const { c, t } of looked) {
      if (out.length >= SHOWN) return;
      if (!t || had.has(`${t.type}:${t.id}`) || !isOut(t.released, now) || !fits(t, ask, country)) continue;
      had.add(`${t.type}:${t.id}`);
      out.push({ title: t, why: c.why, where: [...new Set(streams(t, country).filter((s) => !ask.services.length || ask.services.includes(String(s.provider_id))).map((s) => s.provider_name))] });
    }
  };
  const signedIn = !browseOnly() && !!(await getViewer());
  if (signedIn) {
    const wants = [...((await myWants()) ?? [])].filter((k) => k.startsWith(ask.type)).map((k) => ({ type: ask.type, id: Number(k.split(":")[1]), why: "On your want list" }));
    await consider(shuffle(wants, ask.go));
    // Leave room for something they haven't thought of.
    out.splice(4);
    const liked = (await forYou(60)).filter((c) => c.type === ask.type).map((c) => ({ type: c.type, id: c.id, why: c.note! }));
    await consider(shuffle(liked, ask.go));
    out.splice(5);
  }
  const found = await discoverTonight(ask, country, now);
  const skip = signedIn ? await known(found) : new Set<string>();
  await consider(shuffle(found.filter((c) => !skip.has(`${c.type}:${c.id}`)), ask.go).map((c) => ({ type: c.type, id: c.id, why: "Well liked" })));
  return out;
}
