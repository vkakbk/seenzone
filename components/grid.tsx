import Link from "next/link";
import type { Card } from "@/lib/tmdb";
import { Poster } from "./poster";

export function Grid({ cards, seen }: { cards: Card[]; seen: Map<string, number> }) {
  return (
    <ul className="grid">
      {cards.map((c, i) => {
        const count = seen.get(`${c.type}:${c.id}`);
        return (
          <li key={`${c.type}:${c.id}`}>
            <Link href={`/${c.type}/${c.id}`} className="card">
              <span className="frame">
                <Poster path={c.poster} name={c.name} size={342} eager={i < 6} />
                {count ? <span className="stub">{c.type === "movie" ? "Seen" : `${count} ep${count > 1 ? "s" : ""} seen`}</span> : null}
              </span>
              <span className="name">{c.name}</span>
              <span className="meta">
                <span>{c.year ?? "No date"}</span>
                {c.type === "tv" && <span>TV</span>}
                {c.rating ? <span aria-label={`Rated ${c.rating.toFixed(1)} out of 10`}>★ {c.rating.toFixed(1)}</span> : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function Pager({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pages">
      {page > 1 && <Link href={href(page - 1)} className="button quiet">Previous</Link>}
      <span>Page {page.toLocaleString("en")} of {pages.toLocaleString("en")}</span>
      {page < pages && <Link href={href(page + 1)} className="button quiet">Next</Link>}
    </nav>
  );
}
