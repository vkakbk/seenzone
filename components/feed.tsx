import Link from "next/link";
import { myFeed, type FeedItem } from "@/lib/follows";
import { seenAmong } from "@/lib/seen";
import type { Card } from "@/lib/tmdb";
import { Avatar } from "./avatar";
import { Grid } from "./grid";
import { Icon } from "./icon";
import { Poster } from "./poster";
import { ReviewText } from "./review-text";
import { When } from "./when";

function Entry({ f }: { f: FeedItem }) {
  const to = f.kind === "list" ? `/list/${f.list_id}` : `/${f.media_type}/${f.tmdb_id}${f.season === null ? "" : `?season=${f.season}`}`;
  const name = f.kind === "list" ? f.body : `${f.title}${f.season === null ? "" : `, season ${f.season}`}`;
  return (
    <li>
      <Link href={to} tabIndex={-1} aria-hidden="true"><Poster path={f.poster_path} name={f.title} size={342} /></Link>
      <div>
        <p className="meta"><Link className="by-line" href={`/user/${f.username}`}><Avatar name={f.username} colour={f.colour} picture={f.picture} /><b>{f.username}</b></Link>
          <span>{f.kind === "review" ? "wrote a review" : f.kind === "favourite" ? "has a new favourite" : `shared a list of ${f.items}`}</span><When at={f.at} /></p>
        <h2 className="small"><Link href={to}>{name}</Link></h2>
        {f.rating && <p className="rating"><Icon name="star" size={15} /><span><span className="sr">Rated it </span>{f.rating}/10</span></p>}
        {f.kind === "review" && <ReviewText body={f.body!} spoiler={f.spoiler} by={f.username} />}
      </div>
    </li>
  );
}

export const Feed = ({ items }: { items: FeedItem[] }) => (
  <ul className="review-list with-posters feed">{items.map((f) => <Entry key={`${f.kind}-${f.username}-${f.list_id ?? `${f.media_type}${f.tmdb_id}-${f.season}`}`} f={f} />)}</ul>
);

/** For the home page: the titles behind the latest reviews and favourites. */
export async function FollowingShelf() {
  const cards = new Map<string, Card>();
  for (const f of await myFeed(40, 0)) {
    const key = `${f.media_type}:${f.tmdb_id}`;
    if (f.kind === "list" || cards.has(key)) continue;
    cards.set(key, { type: f.media_type, id: f.tmdb_id, name: f.title, poster: f.poster_path, backdrop: null, year: f.year, rating: null, note: f.kind === "review" ? `Reviewed by ${f.username}` : `A favourite of ${f.username}` });
  }
  if (!cards.size) return null;
  const list = [...cards.values()].slice(0, 14);
  return (
    <section>
      <div className="head"><h2>From people you follow</h2><Link className="button quiet small" href="/following">See all</Link></div>
      <Grid cards={list} seen={await seenAmong(list)} shelf />
    </section>
  );
}
