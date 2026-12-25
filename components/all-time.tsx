import type { AllTime, Favourite } from "@/lib/my-year";
import { countryName } from "@/lib/place-names";
import { hours } from "@/lib/year";
import { Bars } from "./bars";
import { Rows } from "./people";
import { Columns, StillAdding } from "./year";

const MOST = 8;
const n = (x: number) => x.toLocaleString("en");
const about = (p: Favourite, what: string) => ({ ...p, episodes: null, role: `${n(p.count)} ${what}${p.rating ? `, your average ${p.rating}` : ""}` });

/** Everything you've marked, whether or not it has a date. */
export function AllTimeStats({ all }: { all: AllTime }) {
  const facts = [[all.films === 1 ? "Film" : "Films", all.films], [all.episodes === 1 ? "Episode" : "Episodes", all.episodes], [all.shows === 1 ? "Show" : "Shows", all.shows], [all.again === 1 ? "Film watched again" : "Films watched again", all.again], ["Average rating", all.average?.toFixed(1)], [all.reviews === 1 ? "Review" : "Reviews", all.reviews]] as const;
  // Decades you skipped are still shown, so the gaps are honest.
  const [first, last] = [all.decades[0]?.name, all.decades.at(-1)?.name], seen = new Map(all.decades.map((d) => [d.name, d.count]));
  const decades = first === undefined ? [] : Array.from({ length: (last! - first) / 10 + 1 }, (_, i) => ({ name: `${last! - i * 10}s`, count: seen.get(last! - i * 10) ?? 0 }));
  const more = all.countries.length - MOST;
  return (
    <>
      <section>
        <p className="year-hours"><b>{hours(all.minutes)}</b> in front of a screen</p>
        {all.left > 0 && <StillAdding left={all.left} />}
        <dl className="figures">{facts.filter(([, v]) => v).map(([label, v]) => <div key={label}><dt>{label}</dt><dd>{typeof v === "number" ? n(v) : v}</dd></div>)}</dl>
      </section>
      <section className="two-up">
        {all.average !== null && <div><h2>How you rate</h2><Columns caption="How often you gave each rating" bars={all.spread.map((count, i) => ({ label: `${i + 1}`, count, tip: `${i + 1} out of 10: ${n(count)} ${count === 1 ? "time" : "times"}` }))} /></div>}
        {decades.length > 0 && <div><h2>By decade</h2><Bars rows={decades} /></div>}
      </section>
      {(all.directors.length > 0 || all.leads.length > 0) && (
        <section className="two-up">
          {all.directors.length > 0 && <div><h2>Most-watched directors</h2><Rows people={all.directors.map((p) => about(p, "films"))} /></div>}
          {all.leads.length > 0 && <div><h2>Most-watched actors</h2><Rows people={all.leads.map((p) => about(p, "titles"))} /></div>}
        </section>
      )}
      <section className="two-up">
        {all.kinds.length > 0 && <div><h2>By genre</h2><Bars rows={all.kinds} /></div>}
        {all.countries.length > 0 && <div><h2>Where they were made</h2><Bars rows={all.countries.slice(0, MOST).map((c) => ({ ...c, key: c.name, name: countryName(c.name) }))} href={(c) => `/browse?country=${c}`} />{more > 0 && <p className="hint">And {more} more {more === 1 ? "country" : "countries"}.</p>}</div>}
      </section>
      <p className="hint">Counts everything on your list, with or without a date. Directors are for films only, and actors are the first ten names in the cast. Something made in two countries counts for both. Only you can see this page.</p>
    </>
  );
}
