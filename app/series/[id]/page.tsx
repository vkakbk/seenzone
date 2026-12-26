import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Grid } from "@/components/grid";
import { Icon } from "@/components/icon";
import { TmdbProblem } from "@/components/tmdb-problem";
import { seenAmong } from "@/lib/seen";
import { nextPart, shortName } from "@/lib/series";
import { share, tall, wide } from "@/lib/share";
import { getViewer } from "@/lib/supabase";
import { getSeries, TmdbError } from "@/lib/tmdb";

const load = cache(async (id: string) => {
  if (!/^[1-9]\d{0,8}$/.test(id)) return { missing: true as const };
  try {
    return { series: await getSeries(Number(id)) };
  } catch (error) {
    if (error instanceof TmdbError && error.kind === "missing") return { missing: true as const };
    return { error };
  }
});

export async function generateMetadata({ params }: PageProps<"/series/[id]">): Promise<Metadata> {
  const data = await load((await params).id);
  if (!("series" in data) || !data.series) return { title: "Not found" };
  const s = data.series, first = s.parts[0];
  return share(`${s.name} films in order`, s.overview || `All ${s.parts.length} films, in the order they came out.`, wide(first?.backdrop) ?? tall(first?.poster));
}

export default async function SeriesPage({ params }: PageProps<"/series/[id]">) {
  const data = await load((await params).id);
  if ("missing" in data) notFound();
  if ("error" in data) return <div className="wrap"><TmdbProblem error={data.error} /></div>;
  const s = data.series;
  const [viewer, seen] = await Promise.all([getViewer(), seenAmong(s.parts)]);
  await io();
  const today = new Date().toISOString().slice(0, 10);
  const out = s.parts.filter((p) => p.released && p.released <= today).length;
  const next = nextPart(s.parts, new Set(s.parts.filter((p) => seen.has(`movie:${p.id}`)).map((p) => p.id)), today);
  return (
    <div className="wrap stack">
      <header>
        <h1>{s.name}</h1>
        <p className="meta"><span>{s.parts.length} films, in the order they came out</span>{out < s.parts.length && <span>{s.parts.length - out} not out yet</span>}</p>
        {s.overview && <p className="prose part">{s.overview}</p>}
        {viewer && (
          <>
            <p className="tally"><b>{seen.size > 0 && seen.size >= out ? "You're all caught up" : `You've seen ${seen.size} of ${out}`}</b></p>
            {out > 0 && <div className="alike" aria-hidden="true"><span style={{ width: `${Math.min(100, (seen.size / out) * 100)}%` }} /></div>}
          </>
        )}
        {next && <p className="actions"><Link className="button long" href={`/movie/${next.id}`}>Next: {shortName(next.name, s.name)}<Icon name="right" size={18} /></Link></p>}
      </header>
      <section><h2 className="sr">The films</h2><Grid cards={s.parts.map((p, i) => ({ ...p, note: p.released && p.released <= today ? `Film ${i + 1}` : `Film ${i + 1}, not out yet` }))} seen={seen} /></section>
    </div>
  );
}
