import Link from "next/link";
import { browseOnly } from "@/lib/env";
import { myWants } from "@/lib/profiles";
import type { Card } from "@/lib/tmdb";
import { Icon, Score } from "./icon";
import { Poster } from "./poster";
import { Shelf } from "./shelf";
import { SkipMark, WantMark } from "./want-button";

export async function Grid({ cards, seen, shelf, skippable }: { cards: Card[]; seen: Map<string, number>; shelf?: boolean; skippable?: boolean }) {
  const wants = browseOnly() ? null : await myWants();
  const tiles = cards.map((c, i) => {
    const count = seen.get(`${c.type}:${c.id}`);
    return (
      <li key={`${c.type}:${c.id}`}>
        <Link href={`/${c.type}/${c.id}`} className="card">
          <span className="frame">
            <Poster path={c.poster} name={c.name} size={342} eager={!shelf && i < 6} />
            {count ? <span className="stub" data-film={c.type === "movie"}>{c.type === "movie" ? <><Icon name="check" size={17} /><span className="sr">Seen</span></> : `${count} ep${count > 1 ? "s" : ""} seen`}</span> : null}
          </span>
          <span className="name">{c.name}</span>
          <span className="meta">
            <span>{c.year ?? "No date"}</span>
            {c.type === "tv" && <span>TV</span>}
            <Score value={c.rating} />
          </span>
          {c.note && <span className="note">{c.note}</span>}
        </Link>
        {wants && !count && <WantMark type={c.type} id={c.id} name={c.name} on={wants.has(`${c.type}:${c.id}`)} />}
        {skippable && <SkipMark type={c.type} id={c.id} name={c.name} />}
      </li>
    );
  });
  return shelf ? <Shelf>{tiles}</Shelf> : <ul className="grid">{tiles}</ul>;
}

function Arrow({ sign, label, to, href }: { sign: string; label: string; to: number | null; href: (page: number) => string }) {
  // Dead ends stay in place, dimmed, so the other arrows never move under your thumb.
  if (to === null) return <span className="arrow" aria-hidden="true">{sign}</span>;
  return <Link href={href(to)} className="arrow" aria-label={label} title={label}>{sign}</Link>;
}

/** <<< << < current > >> >>> */
export function Pager({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  const back = page > 1, on = page < pages;
  return (
    <nav className="pager" aria-label="Pages">
      <Arrow sign="‹‹‹" label="First page" to={back ? 1 : null} href={href} />
      <Arrow sign="‹‹" label="Back 10 pages" to={back ? Math.max(1, page - 10) : null} href={href} />
      <Arrow sign="‹" label="Previous page" to={back ? page - 1 : null} href={href} />
      <span className="current" aria-current="page" aria-label={`Page ${page} of ${pages}`}>{page}</span>
      <Arrow sign="›" label="Next page" to={on ? page + 1 : null} href={href} />
      <Arrow sign="››" label="Forward 10 pages" to={on ? Math.min(pages, page + 10) : null} href={href} />
      <Arrow sign="›››" label="Last page" to={on ? pages : null} href={href} />
    </nav>
  );
}

/** For lists that don't know how many pages they have. */
export function StepPager({ page, more, href }: { page: number; more: boolean; href: (page: number) => string }) {
  if (page === 1 && !more) return null;
  return (
    <nav className="pager" aria-label="Pages">
      <Arrow sign="‹" label="Previous page" to={page > 1 ? page - 1 : null} href={href} />
      <span className="current" aria-current="page" aria-label={`Page ${page}`}>{page}</span>
      <Arrow sign="›" label="Next page" to={more ? page + 1 : null} href={href} />
    </nav>
  );
}
