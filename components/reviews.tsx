import Link from "next/link";
import { parsePage, type MediaType, type Params } from "@/lib/filters";
import { listReviews, myReview, REVIEWS_PER_PAGE } from "@/lib/reviews";
import { getViewer } from "@/lib/supabase";
import { Pager } from "./grid";
import { Report } from "./report";
import { ReviewEditor } from "./review-editor";
import { ReviewText } from "./review-text";
import { Vote } from "./vote";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

export async function Reviews({ type, id, season, name, seen, query }: {
  type: MediaType; id: number; season: number | null; name: string; seen: boolean; query: Params;
}) {
  const sort = query.sort === "new" ? "new" : "top";
  const page = parsePage(query);
  const [viewer, reviews, mine] = await Promise.all([getViewer(), listReviews(type, id, season, sort, page), myReview(type, id, season)]);
  const total = reviews[0]?.total ?? 0;
  const href = (p: number, s: string = sort) => {
    const q = new URLSearchParams();
    if (season !== null) q.set("season", String(season));
    if (s === "new") q.set("sort", "new");
    if (p > 1) q.set("page", String(p));
    return `/${type}/${id}?${q}#reviews`;
  };
  const signIn = viewer ? null : `/signin?next=${encodeURIComponent(`/${type}/${id}${season === null ? "" : `?season=${season}`}`)}`;

  return (
    <section id="reviews" className="reviews">
      <h2>Reviews{season === null ? "" : ` of ${name}`}</h2>
      {signIn ? <p><Link className="button" href={signIn}>Sign in to write a review</Link></p>
        : seen || mine ? <ReviewEditor key={`${viewer!.id}-${season}`} type={type} id={id} season={season} name={name} existing={mine} />
        : <p>{type === "movie" ? "Mark it as seen to write a review." : "Mark at least one episode as seen to review this season."}</p>}
      {reviews.length > 0 && (
        <nav className="seasons" aria-label="Sort reviews">
          <Link href={href(1, "top")} scroll={false} aria-current={sort === "top" ? "page" : undefined}>Top</Link>
          <Link href={href(1, "new")} scroll={false} aria-current={sort === "new" ? "page" : undefined}>Newest</Link>
        </nav>
      )}
      {!reviews.length && <p>{page > 1 ? "No more reviews." : "No reviews yet."}</p>}
      <ul className="review-list">
        {reviews.map((r) => (
          <li key={r.id}>
            <p className="meta"><b>{r.username}</b><span>{day.format(new Date(r.created_at))}</span>{r.edited && <span>Edited</span>}</p>
            <ReviewText key={r.body} body={r.body} spoiler={r.spoiler} by={r.username} />
            <div className="row">
              <Vote key={`${viewer?.id}-${r.score}-${r.my_vote}-${r.frozen}`} id={r.id} by={r.username} score={r.score} frozen={r.frozen} mine={r.mine} initial={r.my_vote} signIn={signIn} />
              {viewer && !r.mine && <Report id={r.id} by={r.username} />}
            </div>
          </li>
        ))}
      </ul>
      <Pager page={page} pages={Math.ceil(total / REVIEWS_PER_PAGE)} href={(p) => href(p)} />
    </section>
  );
}
