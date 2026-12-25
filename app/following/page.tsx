import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dropFollower } from "@/app/follow-actions";
import { ActButton } from "@/components/act-button";
import { Avatar } from "@/components/avatar";
import { Feed } from "@/components/feed";
import { FollowButton } from "@/components/follow-button";
import { Face } from "@/components/people";
import { Grid, StepPager } from "@/components/grid";
import { Pills } from "@/components/pills";
import { browseOnly } from "@/lib/env";
import { parsePage } from "@/lib/filters";
import { myFeed, myMatches, myPeople, myTastes } from "@/lib/follows";
import { seenAmong } from "@/lib/seen";
import { myStars, type Star } from "@/lib/stars";
import { profile } from "@/lib/profiles";
import { getViewer } from "@/lib/supabase";
import type { Card } from "@/lib/tmdb";

export const metadata: Metadata = { title: "Following" };
const SIZE = 20;

const day = (date: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(date));

async function Stars({ stars }: { stars: Star[] }) {
  if (!stars.length) return <><p>Follow actors, directors and writers to see what they&apos;re making next. Open someone&apos;s page from the cast of a film, and press Follow.</p><p><Link className="button" href="/search">Search for someone</Link></p></>;
  const soon = new Map<string, Card & { date: string; who: string[] }>();
  for (const s of stars) for (const w of s.coming) {
    if (!w.date) continue;
    const key = `${w.type}:${w.id}`, had = soon.get(key);
    if (had) had.who.push(s.name);
    else soon.set(key, { type: w.type, id: w.id, name: w.name, poster: w.poster, backdrop: null, year: Number(w.date.slice(0, 4)), rating: null, date: w.date, who: [s.name] });
  }
  const cards = [...soon.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 30).map((c) => ({ ...c, note: `${day(c.date)}, ${c.who.slice(0, 2).join(" and ")}${c.who.length > 2 ? ` and ${c.who.length - 2} more` : ""}` }));
  return (
    <>
      <h2>Coming up</h2>
      {cards.length ? <Grid cards={cards} seen={await seenAmong(cards)} shelf /> : <p>Nothing with a date yet. The bell will tell you when there is something new.</p>}
      <h2 className="part">You follow</h2>
      <ul className="plain-list">
        {stars.map((s) => (
          <li key={s.id}>
            <Link className="by-line" href={`/person/${s.id}`}><Face person={s} size={48} /><span><b>{s.name}</b><span className="hint">{s.coming.length ? `${s.coming.length} coming up` : "Nothing announced"}</span></span></Link>
            <span className="row"><FollowButton name={s.name} on star={s.id} /></span>
          </li>
        ))}
      </ul>
    </>
  );
}

export default async function FollowingPage({ searchParams }: PageProps<"/following">) {
  if (browseOnly()) redirect("/");
  if (!(await getViewer())) redirect("/signin?next=/following");
  const query = await searchParams;
  const page = parsePage(query), show = ["people", "followers", "together", "stars"].includes(String(query.show)) ? query.show : "";
  const find = String(query.find ?? "").trim().toLowerCase().replace(/^@/, "").slice(0, 20);
  if (/^[a-z0-9_]{3,20}$/.test(find) && (await profile(find))) redirect(`/user/${find}`);
  const [people, followers, matches, tastes, stars, feed] = await Promise.all([myPeople(false), myPeople(true), myMatches(), myTastes(), myStars(), show ? [] : myFeed(SIZE + 1, (page - 1) * SIZE)]);
  const list = show === "people" ? people : followers;
  return (
    <div className="wrap">
      <h1>Following</h1>
      <form className="inline-form find" action="/following">
        <div className="bare"><label>Find someone by username<input name="find" defaultValue={find} maxLength={21} autoCapitalize="none" autoComplete="off" spellCheck={false} required /></label><button className="button quiet">Find</button></div>
        {find && <p role="status">Nobody is called {find}. Usernames have to match exactly.</p>}
      </form>
      <Pills label="Show" items={[
        { href: "/following", name: "Latest", on: !show },
        { href: "/following?show=people", name: `You follow ${people.length}`, on: show === "people" },
        { href: "/following?show=followers", name: `Follow you ${followers.length}`, on: show === "followers" },
        { href: "/following?show=together", name: `Together${matches.length + tastes.length ? ` ${matches.length + tastes.length}` : ""}`, on: show === "together" },
        { href: "/following?show=stars", name: `Actors and directors${stars.length ? ` ${stars.length}` : ""}`, on: show === "stars" },
      ]} />
      {!show ? (
        <>
          {feed.length ? <Feed items={feed.slice(0, SIZE)} />
            : <p>{page > 1 ? "That's everything." : people.length ? "Nothing from them yet. Their new reviews, favourites and public lists show up here." : "You don't follow anyone yet. Open someone's profile from a review, and press Follow."}</p>}
          {!feed.length && !people.length && page === 1 && <p><Link className="button" href="/browse?sort=top">Find a film with reviews</Link></p>}
          <StepPager page={page} more={feed.length > SIZE} href={(p) => `/following?page=${p}`} />
        </>
      ) : show === "stars" ? <Stars stars={stars} /> : show === "together" ? (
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
