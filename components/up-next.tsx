import Link from "next/link";
import { byDate, comingUp, upNext, type Coming } from "@/lib/up-next";
import { NextCard, WatchAgain } from "./next-up";
import { Poster } from "./poster";
import { Shelf } from "./shelf";

const day = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(date));

/** For the home page. Nothing at all when there's nothing to watch next. */
export async function UpNextShelf() {
  const { ready } = await upNext(12);
  if (!ready.length) return null;
  return (
    <section>
      <div className="head"><h2>Up next</h2><Link className="button quiet small" href="/seen?show=next">See all</Link></div>
      <Shelf kind="next-row" label="Up next">{ready.map((n) => <li key={n.id}><NextCard next={n} /></li>)}</Shelf>
    </section>
  );
}

function ComingRow({ c }: { c: Coming }) {
  return (
    <li>
      <Link href={`/${c.type}/${c.id}`}>
        <Poster path={c.poster} name={c.name} size={342} />
        <span><b>{c.name}</b><span className="hint">{c.detail ?? (c.type === "movie" ? "Film on your want list" : "Show on your want list")}</span></span>
        <span className={c.out ? "when out" : "when"}>{c.out ? "Out now" : c.date ? day(c.date) : "No date yet"}</span>
      </Link>
    </li>
  );
}

/** The whole tab: what to watch next, what's coming, and shows you've stopped. */
export async function UpNextPage() {
  const [{ ready, waiting, stopped }, wanted] = await Promise.all([upNext(60), comingUp()]);
  const coming = [...waiting, ...wanted.filter((w) => !waiting.some((x) => x.key === w.key))].sort(byDate);
  return (
    <div className="stack">
      <section>
        <h2>Ready to watch</h2>
        {ready.length ? <ul className="next-grid">{ready.map((n) => <li key={n.id}><NextCard next={n} canStop /></li>)}</ul>
          : <><p>You&apos;re all caught up. Mark an episode as seen and the next one shows up here.</p><p><Link className="button" href="/browse?type=tv">Find a show</Link></p></>}
      </section>
      <section>
        <h2>Coming up</h2>
        {coming.length ? <ul className="coming">{coming.map((c) => <ComingRow key={c.key} c={c} />)}</ul>
          : <p>No dates yet. New episodes of your shows and releases from your want list appear here.</p>}
        {coming.length > 0 && <p className="hint">Dates come from TMDB. A film&apos;s date can be different in your country.</p>}
      </section>
      {stopped.length > 0 && (
        <section>
          <h2>Shows you stopped</h2>
          <ul className="plain-list">{stopped.map((s) => <li key={s.id}><Link href={`/tv/${s.id}`}>{s.name}</Link><WatchAgain id={s.id} name={s.name} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}
