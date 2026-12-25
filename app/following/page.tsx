import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dropFollower } from "@/app/follow-actions";
import { ActButton } from "@/components/act-button";
import { Avatar } from "@/components/avatar";
import { Feed } from "@/components/feed";
import { FollowButton } from "@/components/follow-button";
import { StepPager } from "@/components/grid";
import { browseOnly } from "@/lib/env";
import { parsePage } from "@/lib/filters";
import { myFeed, myMatches, myPeople, myTastes } from "@/lib/follows";
import { profile } from "@/lib/profiles";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Following" };
const SIZE = 20;

export default async function FollowingPage({ searchParams }: PageProps<"/following">) {
  if (browseOnly()) redirect("/");
  if (!(await getViewer())) redirect("/signin?next=/following");
  const query = await searchParams;
  const page = parsePage(query), show = ["people", "followers", "together"].includes(String(query.show)) ? query.show : "";
  const find = String(query.find ?? "").trim().toLowerCase().replace(/^@/, "").slice(0, 20);
  if (/^[a-z0-9_]{3,20}$/.test(find) && (await profile(find))) redirect(`/user/${find}`);
  const [people, followers, matches, tastes, feed] = await Promise.all([myPeople(false), myPeople(true), myMatches(), myTastes(), show ? [] : myFeed(SIZE + 1, (page - 1) * SIZE)]);
  const list = show === "people" ? people : followers;
  return (
    <div className="wrap">
      <h1>Following</h1>
      <form className="inline-form find" action="/following">
        <div className="bare"><label>Find someone by username<input name="find" defaultValue={find} maxLength={21} autoCapitalize="none" autoComplete="off" spellCheck={false} required /></label><button className="button quiet">Find</button></div>
        {find && <p role="status">Nobody is called {find}. Usernames have to match exactly.</p>}
      </form>
      <nav className="seasons" aria-label="Show">
        <Link href="/following" aria-current={show ? undefined : "page"}>Latest</Link>
        <Link href="/following?show=people" aria-current={show === "people" ? "page" : undefined}>You follow {people.length}</Link>
        <Link href="/following?show=followers" aria-current={show === "followers" ? "page" : undefined}>Follow you {followers.length}</Link>
        <Link href="/following?show=together" aria-current={show === "together" ? "page" : undefined}>Together{matches.length + tastes.length ? ` ${matches.length + tastes.length}` : ""}</Link>
      </nav>
      {!show ? (
        <>
          {feed.length ? <Feed items={feed.slice(0, SIZE)} />
            : <p>{page > 1 ? "That's everything." : people.length ? "Nothing from them yet. Their new reviews, favourites and public lists show up here." : "You don't follow anyone yet. Open someone's profile from a review, and press Follow."}</p>}
          <StepPager page={page} more={feed.length > SIZE} href={(p) => `/following?page=${p}`} />
        </>
      ) : show === "together" ? (
        <>
          <h2>Pick together</h2>
          <p>Choose something to watch with a friend, from what&apos;s on both your want lists.{!matches.length && " Open the profile of someone you follow who follows you back, and press Pick together."}</p>
          {matches.length > 0 && (
            <ul className="plain-list">
              {matches.map((m) => (
                <li key={m.username}>
                  <Link className="by-line" href={`/user/${m.username}`}><Avatar name={m.username} colour={m.colour} picture={m.picture} /><b>{m.username}</b></Link>
                  <span className="row"><span className="soft">{m.state === "asked" ? "Waiting for them" : m.state === "asks_me" ? "Asked you" : m.titles === 1 ? "1 title" : `${m.titles} titles`}</span>
                    <Link className={m.state === "asks_me" ? "button" : "button quiet"} href={`/user/${m.username}/together`}>{m.state === "asks_me" ? "Answer" : "Open"}<span className="sr"> {m.username}</span></Link></span>
                </li>
              ))}
            </ul>
          )}
          <h2 className="part">Compare taste</h2>
          <p>See how alike your ratings are, and where you differ most.{!tastes.length && " Open the profile of someone you follow who follows you back, and press Compare taste."}</p>
          {tastes.length > 0 && (
            <ul className="plain-list">
              {tastes.map((t) => (
                <li key={t.username}>
                  <Link className="by-line" href={`/user/${t.username}`}><Avatar name={t.username} colour={t.colour} picture={t.picture} /><b>{t.username}</b></Link>
                  <span className="row"><span className="soft">{t.state === "asked" ? "Waiting for them" : t.state === "asks_me" ? "Asked you" : t.percent === null ? "Not enough ratings yet" : `${t.percent}% alike`}</span>
                    <Link className={t.state === "asks_me" ? "button" : "button quiet"} href={`/user/${t.username}/taste`}>{t.state === "asks_me" ? "Answer" : "Compare"}<span className="sr"> {t.username}</span></Link></span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : list.length ? (
        <ul className="plain-list">
          {list.map((p) => (
            <li key={p.username}>
              <Link className="by-line" href={`/user/${p.username}`}><Avatar name={p.username} colour={p.colour} picture={p.picture} /><b>{p.username}</b></Link>
              <span className="row">{show === "people" ? <FollowButton name={p.username} on /> : <ActButton act={dropFollower.bind(null, p.username)} label={`Remove ${p.username}`} sure={`Remove ${p.username} from the people who follow you? They won't be told.`}>Remove</ActButton>}</span>
            </li>
          ))}
        </ul>
      ) : <p>{show === "people" ? "You don't follow anyone yet." : "Nobody follows you yet."}</p>}
      {show === "followers" && <p className="hint part">Only you can see this. To stop someone following you again, block them on their profile.</p>}
    </div>
  );
}
