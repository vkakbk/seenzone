import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { blockPerson } from "@/app/follow-actions";
import { ActButton } from "@/components/act-button";
import { Avatar } from "@/components/avatar";
import { FollowButton } from "@/components/follow-button";
import { Grid, Pager, StepPager } from "@/components/grid";
import { Icon } from "@/components/icon";
import { ListTiles } from "@/components/list-tiles";
import { Poster } from "@/components/poster";
import { ReviewText } from "@/components/review-text";
import { Unblock } from "@/components/unblock";
import { When } from "@/components/when";
import { browseOnly } from "@/lib/env";
import { parsePage } from "@/lib/filters";
import { howWeStand } from "@/lib/follows";
import { listsOf } from "@/lib/lists";
import { isStaff } from "@/lib/people";
import { profile, profileReviews, profileSeen } from "@/lib/profiles";
import { seenAmong } from "@/lib/seen";
import { share } from "@/lib/share";
import { getViewer } from "@/lib/supabase";

const REVIEWS = 10, SEEN = 48;

export async function generateMetadata({ params }: PageProps<"/user/[name]">): Promise<Metadata> {
  // People, not films, so search engines are asked to leave these alone.
  const { name } = await params;
  return { ...(/^[a-z0-9_]{3,20}$/.test(name) ? share(name, `Reviews, favourites and lists by ${name} on Seenzone.`) : { title: "Not found" }), robots: { index: false } };
}

export default async function UserPage({ params, searchParams }: PageProps<"/user/[name]">) {
  if (browseOnly()) redirect("/");
  const [{ name }, query, viewer] = await Promise.all([params, searchParams, getViewer()]);
  const p = /^[a-z0-9_]{3,20}$/.test(name) ? await profile(name) : null;
  if (!p) notFound();
  const page = parsePage(query);
  const canSee = p.mine || p.shows_seen;
  
  const [lists, stand] = await Promise.all([listsOf(name), p.mine ? null : howWeStand(name)]);
  const tab = canSee && query.show === "seen" ? "seen" : lists.length && query.show === "lists" ? "lists" : "reviews";
  const [reviews, seen] = await Promise.all([
    tab === "reviews" ? profileReviews(name, REVIEWS, (page - 1) * REVIEWS) : [], tab === "seen" ? profileSeen(name, SEEN + 1, (page - 1) * SEEN) : [],
  ]);
  const favourites = p.favourites.map((f) => ({ ...f, backdrop: null, rating: null }));
  const marks = await seenAmong([...favourites, ...seen]);
  const href = (to: number) => `/user/${name}?${new URLSearchParams({ ...(tab === "seen" && { show: "seen" }), ...(to > 1 && { page: String(to) }) })}`;
  const s = p.stats;

  return (
    <div className="wrap stack">
      <header className="profile">
        <Avatar name={p.username} colour={p.colour} picture={p.picture} size={104} />
        <div>
          <h1>{p.username}</h1>
          <p className="meta">{p.staff && <span className="mod">Moderator</span>}<span>Joined <When at={p.joined} only="date" /></span>{stand?.follows_me && <span>Follows you</span>}</p>
          <div className="row">
            {!p.mine && !viewer && <Link className="button" href={`/signin?next=/user/${name}`}>Follow</Link>}
            {stand && (stand.blocked ? <><span>You&apos;ve blocked them.</span><Unblock username={name} /></> : <><FollowButton name={name} on={stand.following} />{(stand.together || (stand.following && stand.follows_me)) && <Link className="button quiet" href={`/user/${name}/together`}>{stand.together === "asks_me" ? "Asked to pick together" : "Pick together"}</Link>}{(stand.taste || (stand.following && stand.follows_me)) && <Link className="button quiet" href={`/user/${name}/taste`}>{stand.taste === "asks_me" ? "Asked to compare taste" : "Compare taste"}</Link>}<ActButton className="plain" act={blockPerson.bind(null, name)} label={`Block ${name}`} sure={`Block ${name}? You won't see their messages in rooms, and neither of you can follow the other. They won't be told.`}>Block</ActButton></>)}
            {p.mine && <Link className="button quiet" href="/account#profile">Edit profile</Link>}{p.mine && <Link className="button quiet" href="/year?y=all">Your stats</Link>}{!p.mine && isStaff(viewer?.role) && <Link className="button quiet" href={`/mod/people/${name}`}>Moderate</Link>}</div>
        </div>
      </header>
      {s && (
        <section>
          <h2 className="sr">In numbers</h2>
          <dl className="figures">
            {([[s.films === 1 ? "Film seen" : "Films seen", s.films], ["Seen this year", s.films_this_year], [s.shows === 1 ? "Show" : "Shows", s.shows], [s.episodes === 1 ? "Episode" : "Episodes", s.episodes], ["Average rating", s.average?.toFixed(1)]] as const).filter(([, n]) => n !== undefined).map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}
          </dl>
          {p.mine && !p.shows_seen && <p className="hint">Only you can see these numbers and your seen list. You can change that in Edit profile.</p>}
        </section>
      )}
      {favourites.length > 0 && <section><h2>Favourites</h2><Grid cards={favourites} seen={marks} shelf /></section>}
      <section>
        <h2 className={canSee || lists.length ? "sr" : undefined}>{tab === "seen" ? "Seen" : tab === "lists" ? "Lists" : "Reviews"}</h2>
        {(canSee || lists.length > 0) && (
          <nav className="seasons" aria-label="Show">
            <Link href={`/user/${name}`} scroll={false} aria-current={tab === "reviews" ? "page" : undefined}>Reviews {p.reviews}</Link>
            {lists.length > 0 && <Link href={`/user/${name}?show=lists`} scroll={false} aria-current={tab === "lists" ? "page" : undefined}>Lists {lists.length}</Link>}
            {canSee && <Link href={`/user/${name}?show=seen`} scroll={false} aria-current={tab === "seen" ? "page" : undefined}>Seen</Link>}
          </nav>
        )}
        {tab === "lists" ? <ListTiles lists={lists} mine={p.mine} /> : tab === "reviews" ? (
          <>
            {!reviews.length && <p>{page > 1 ? "No more reviews." : "No reviews yet."}</p>}
            <ul className="review-list with-posters">
              {reviews.map((r) => {
                const to = `/${r.media_type}/${r.tmdb_id}${r.season_number === null ? "" : `?season=${r.season_number}`}`;
                return (
                  <li key={r.id}>
                    <Link href={to} tabIndex={-1} aria-hidden="true"><Poster path={r.poster_path} name={r.title} size={342} /></Link>
                    <div>
                      <h3><Link href={to}>{r.title}{r.season_number === null ? "" : `, season ${r.season_number}`}</Link></h3>
                      <p className="meta">{r.rating && <span className="rating"><Icon name="star" size={15} /><span><span className="sr">Rated it </span>{r.rating}/10</span></span>}<When at={r.created_at} />{r.edited && <span>Edited</span>}</p>
                      <ReviewText body={r.body} spoiler={r.spoiler} by={p.username} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pager page={page} pages={Math.ceil((reviews[0]?.total ?? 0) / REVIEWS)} href={href} />
          </>
        ) : (
          <>
            {seen.length ? <Grid cards={seen.slice(0, SEEN)} seen={marks} /> : <p>{page > 1 ? "That's the end of the list." : "Nothing here yet."}</p>}
            <StepPager page={page} more={seen.length > SEEN} href={href} />
          </>
        )}
      </section>
    </div>
  );
}
