import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AllTimeStats } from "@/components/all-time";
import { Grid } from "@/components/grid";
import { Months, StillAdding, YearPicture } from "@/components/year";
import { browseOnly } from "@/lib/env";
import { myAllTime, myYear, myYears } from "@/lib/my-year";
import { getViewer } from "@/lib/supabase";
import { addUp, hours } from "@/lib/year";

export const metadata: Metadata = { title: "Your stats" };

export default async function YearPage({ searchParams }: PageProps<"/year">) {
  if (browseOnly()) redirect("/");
  const viewer = await getViewer();
  if (!viewer) redirect("/signin?next=/year");
  await io();
  const now = new Date().getUTCFullYear();
  const [years, query] = await Promise.all([myYears(), searchParams]);
  const asked = Number(query.y), year = years.some((y) => y.year === asked) ? asked : years[0]?.year;
  // Things without a date belong to no year, but they still count for all time.
  const all = query.y === "all" || !year ? await myAllTime() : null;
  const pills = <nav className="seasons" aria-label="Year"><Link href="/year?y=all" aria-current={all ? "page" : undefined}>All time</Link>{years.map((y) => <Link key={y.year} href={`/year?y=${y.year}`} aria-current={!all && y.year === year ? "page" : undefined}>{y.year}</Link>)}</nav>;
  if (all && (all.films || all.shows)) return <div className="wrap"><h1>All time</h1>{pills}<div className="stack"><AllTimeStats all={all} /></div></div>;
  if (!year) return (
    <div className="wrap"><h1>Your stats</h1><p>Mark what you watch, and it all adds up here: films, hours, favourite genres, directors and actors.</p>
      <p className="actions"><Link className="button" href="/browse">Find something you&apos;ve watched</Link><Link className="button quiet" href="/import">Bring in your history</Link></p></div>
  );
  const { rows, reviews, left } = await myYear(year);
  const sum = addUp(rows);
  const marks = new Map<string, number>();
  for (const r of rows) marks.set(`${r.type}:${r.id}`, (marks.get(`${r.type}:${r.id}`) ?? 0) + r.times);
  const facts = [[sum.films === 1 ? "Film" : "Films", sum.films.toLocaleString("en")], [sum.episodes === 1 ? "Episode" : "Episodes", sum.episodes.toLocaleString("en")], [sum.shows === 1 ? "Show" : "Shows", sum.shows.toLocaleString("en")], ["Films watched again", sum.again ? sum.again.toLocaleString("en") : undefined], ["Average rating", sum.average?.toFixed(1)], [reviews === 1 ? "Review" : "Reviews", reviews ? reviews.toLocaleString("en") : undefined]] as const;
  return (
    <div className="wrap">
      <h1>{year === now ? `${year} so far` : `Your ${year}`}</h1>
      {pills}
      <div className="stack">
        <section>
          <p className="year-hours"><b>{hours(sum.minutes)}</b> in front of a screen</p>
          {left > 0 && <StillAdding left={left} />}
          <dl className="figures">{facts.filter(([, n]) => n !== undefined).map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
        </section>
        {sum.best.length > 0 && <section><h2>Your highest rated</h2><Grid cards={sum.best.map((b) => ({ ...b, backdrop: null, note: `You gave it ${b.rating}`, rating: null }))} seen={marks} shelf /></section>}
        <section><h2>When you watched</h2><div className="two-up"><Months months={sum.months} what="films" /><Months months={sum.months} what="episodes" /></div></section>
        {(sum.kinds.length > 0 || sum.makers.length > 0) && (
          <section className="two-up">
            {sum.kinds.length > 0 && <div><h2>Mostly</h2><ol className="ranks">{sum.kinds.map((k) => <li key={k.name}><span>{k.name}</span><span className="hint">{k.count} {k.count === 1 ? "title" : "titles"}</span></li>)}</ol></div>}
            {sum.makers.length > 0 && <div><h2>Directors you kept going back to</h2><ol className="ranks">{sum.makers.map((m) => <li key={m.name}><span>{m.name}</span><span className="hint">{m.count} films</span></li>)}</ol></div>}
          </section>
        )}
        {sum.films > 1 && (
          <section><h2>Bookends</h2><dl className="bookends">
            {([["First film", sum.first], ["Latest film", sum.last], ["Longest film", sum.longest]] as const).map(([label, t]) => t && <div key={label}><dt>{label}</dt><dd><Link href={`/${t.type}/${t.id}`}>{t.name}</Link>{label === "Longest film" && ` (${Math.floor(sum.longest!.minutes / 60)}h ${sum.longest!.minutes % 60}m)`}</dd></div>)}
          </dl></section>
        )}
        {left === 0 && <section><YearPicture name={viewer.username} year={year} sum={sum} /></section>}
        <p className="hint">Goes by the day you watched something. You can change that on its page. Hours use each film&apos;s length and an ordinary episode&apos;s length from TMDB. Only you can see this page.</p>
      </div>
    </div>
  );
}
