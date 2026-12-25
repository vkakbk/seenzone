import Link from "next/link";
import { reportReview } from "@/app/review-actions";
import { parsePage, type MediaType, type Params } from "@/lib/filters";
import { listReviews, myReview, REVIEWS_PER_PAGE, type Review, type ReviewReply } from "@/lib/reviews";
import { titleScore } from "@/lib/ratings";
import { getViewer } from "@/lib/supabase";
import { Avatar } from "./avatar";
import { Pager } from "./grid";
import { Icon } from "./icon";
import { Report } from "./report";
import { ReviewReplies } from "./review-replies";
import { ReviewEditor } from "./review-editor";
import { ReviewText } from "./review-text";
import { Stars } from "./stars";
import { Vote } from "./vote";
import { When } from "./when";

/** One review in a list, or on its own page with `first`, the replies already fetched. */
export function ReviewItem({ r, viewer, signIn, first }: { r: Review; viewer: boolean; signIn: string | null; first?: ReviewReply[] }) {
  return (
    <li>
      <p className="meta"><Link className="by-line" href={`/user/${r.username}`}><Avatar name={r.username} colour={r.colour} picture={r.picture} /><b>{r.username}</b></Link>{r.rating && <span className="rating"><Icon name="star" size={15} /><span><span className="sr">Rated it </span>{r.rating}<span aria-hidden="true">/10</span><span className="sr"> out of 10</span></span></span>}<When at={r.created_at} />{r.edited && <span>Edited</span>}</p>
      <ReviewText key={r.body} body={r.body} spoiler={r.spoiler} by={r.username} />
      <div className="row">
        <Vote key={`${viewer}-${r.score}-${r.my_vote}-${r.frozen}`} id={r.id} by={r.username} score={r.score} frozen={r.frozen} mine={r.mine} initial={r.my_vote} signIn={signIn} />
        {viewer && !r.mine && <Report what={`${r.username}'s review`} send={reportReview.bind(null, r.id)} />}
        <ReviewReplies key={`replies-${viewer}`} review={r.id} by={r.username} count={r.replies} covered={r.spoiler} signedIn={viewer} signIn={signIn} first={first} />
      </div>
    </li>
  );
}

export async function Reviews({ type, id, season, name, seen, query }: {
  type: MediaType; id: number; season: number | null; name: string; seen: boolean; query: Params;
}) {
  const sort = query.sort === "new" ? "new" : "top";
  const page = parsePage(query);
  const [viewer, score, reviews, mine] = await Promise.all([getViewer(), season === null ? null : titleScore(type, id, season), listReviews(type, id, season, sort, page), myReview(type, id, season)]);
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
      {score?.score && <p className="rating"><Icon name="star" size={15} /><span><b>{score.score.toFixed(1)}</b> from {score.people} Seenzone ratings of this season</span></p>}
      {viewer && seen && score && <Stars key={`${viewer.id}-${season}`} type={type} id={id} season={season} name={name} initial={score.mine} />}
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
          <ReviewItem key={r.id} r={r} viewer={!!viewer} signIn={signIn} />
        ))}
      </ul>
      <Pager page={page} pages={Math.ceil(total / REVIEWS_PER_PAGE)} href={(p) => href(p)} />
    </section>
  );
}
