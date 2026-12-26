import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { FollowButton } from "@/components/follow-button";
import { Grid, Pager } from "@/components/grid";
import { Face } from "@/components/people";
import { TmdbProblem } from "@/components/tmdb-problem";
import { ageAt } from "@/lib/filmography";
import { parsePage } from "@/lib/filters";
import { browseOnly } from "@/lib/env";
import { seenAmong } from "@/lib/seen";
import { followsStar } from "@/lib/stars";
import { share, tall } from "@/lib/share";
import { getViewer } from "@/lib/supabase";
import { getPerson, TmdbError } from "@/lib/tmdb";

const SIZE = 48;
const day = (date: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(date));

const load = cache(async (id: string) => {
  if (!/^[1-9]\d{0,8}$/.test(id)) return { missing: true as const };
  try {
    return { person: await getPerson(Number(id)) };
  } catch (error) {
    if (error instanceof TmdbError && error.kind === "missing") return { missing: true as const };
    return { error };
  }
});

export async function generateMetadata({ params }: PageProps<"/person/[id]">): Promise<Metadata> {
  const data = await load((await params).id);
  if (!("person" in data) || !data.person) return { title: "Not found" };
  return share(data.person.name, `Everything ${data.person.name} has worked on, and how much of it you've seen.`, tall(data.person.photo));
}

export default async function PersonPage({ params, searchParams }: PageProps<"/person/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const data = await load(id);
  if ("missing" in data) notFound();
  if ("error" in data) return <div className="wrap"><TmdbProblem error={data.error} /></div>;
  const p = data.person;
  const page = parsePage(query);
  const group = p.groups.find((g) => g.slug === query.show) ?? p.groups[0];
  const [viewer, seen, following] = await Promise.all([getViewer(), seenAmong(p.all), browseOnly() ? false : followsStar(p.id)]);
  await io();
  const today = new Date().toISOString();
  const href = (show: string, to = 1) => {
    const q = new URLSearchParams();
    if (show !== p.groups[0].slug) q.set("show", show);
    if (to > 1) q.set("page", String(to));
    return `/person/${p.id}${q.size ? `?${q}` : ""}`;
  };
  const [intro, ...rest] = p.biography.split(/\n{2,}/).filter(Boolean);

  return (
    <div className="wrap stack">
      <header className="profile person">
        <Face person={p} size={150} />
        <div>
          <h1>{p.name}</h1>
          <p className="meta">
            {p.mainly && <span>{p.mainly}</span>}
            {p.born && <span>Born {day(p.born)}{!p.died && ageAt(p.born, today) < 120 ? ` (${ageAt(p.born, today)})` : ""}</span>}
            {p.died && <span>Died {day(p.died)}{p.born ? ` (${ageAt(p.born, p.died)})` : ""}</span>}
            {p.from && <span>{p.from}</span>}
          </p>
          {!browseOnly() && !p.died && <div className="row">{viewer ? <FollowButton name={p.name} on={following} star={p.id} /> : <Link className="button" href={`/signin?next=/person/${p.id}`}>Follow</Link>}<span className="hint">{following ? "The bell tells you when something new is coming." : "Hear when something new is coming."}</span></div>}
          {viewer && p.all.length > 0 && <p className="tally"><b>You&apos;ve seen {seen.size} of {p.all.length}</b></p>}
        </div>
      </header>
      {intro && <section className="prose"><h2 className="sr">About</h2><p>{intro}</p>{rest.length > 0 && <details className="more"><summary>Read more</summary>{rest.map((t, i) => <p key={i}>{t}</p>)}</details>}</section>}
      {p.knownFor.length > 2 && <section><h2>Known for</h2><Grid cards={p.knownFor} seen={seen} shelf /></section>}
      <section id="works">
        <h2>Everything they&apos;ve worked on</h2>
        {group ? (
          <>
            {p.groups.length > 1 && (
              <nav className="seasons" aria-label="Kind of work">
                {p.groups.map((g) => <Link key={g.slug} href={href(g.slug)} scroll={false} aria-current={g === group ? "page" : undefined}>{g.name} {g.works.length}</Link>)}
              </nav>
            )}
            {group.works.length > (page - 1) * SIZE ? <Grid cards={group.works.slice((page - 1) * SIZE, page * SIZE)} seen={seen} /> : <p>That&apos;s the end of the list.</p>}
            <Pager page={page} pages={Math.ceil(group.works.length / SIZE)} href={(to) => `${href(group.slug, to)}#works`} />
          </>
        ) : <p>TMDB doesn&apos;t list anything for them yet.</p>}
      </section>
    </div>
  );
}
