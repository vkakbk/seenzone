import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { askMatch, endMatch } from "@/app/follow-actions";
import { ActButton } from "@/components/act-button";
import { FollowButton } from "@/components/follow-button";
import { Grid } from "@/components/grid";
import { Icon } from "@/components/icon";
import { Poster } from "@/components/poster";
import { browseOnly } from "@/lib/env";
import { bothWant, howWeStand } from "@/lib/follows";
import { seenAmong } from "@/lib/seen";
import { getViewer } from "@/lib/supabase";
import { shuffle } from "@/lib/tonight";

export const metadata: Metadata = { title: "Pick together", robots: { index: false } };

export default async function TogetherPage({ params, searchParams }: PageProps<"/user/[name]/together">) {
  if (browseOnly()) redirect("/");
  const [{ name }, query, viewer] = await Promise.all([params, searchParams, getViewer()]);
  if (!/^[a-z0-9_]{3,20}$/.test(name)) notFound();
  if (!viewer) redirect(`/signin?next=/user/${name}/together`);
  const stand = viewer.username === name ? null : await howWeStand(name);
  if (!stand) notFound();
  const back = <Link href={`/user/${name}`} className="button quiet small back"><Icon name="left" size={18} />{name}</Link>;
  const how = <p>You&apos;ll each see the titles that are on <b>both</b> your want lists, and nothing else from them. Either of you can stop at any time, and unfollowing or blocking stops it too.</p>;

  if (stand.together !== "on") return (
    <div className="wrap">
      <p>{back}</p>
      <h1>Pick something with {name}</h1>
      <div className="prose">{how}</div>
      {stand.blocked ? <p>You&apos;ve blocked them, so you can&apos;t pick together.</p>
        : stand.together === "asks_me" ? (
          <>
            <p><b>{name} asked to pick together.</b></p>
            <div className="row"><ActButton className="button" act={askMatch.bind(null, name)}>Yes, let&apos;s pick</ActButton><ActButton act={endMatch.bind(null, name)}>No thanks</ActButton></div>
            <p className="hint part">They won&apos;t be told if you say no.</p>
          </>
        ) : stand.together === "asked" ? (
          <><p role="status"><b>You&apos;ve asked. It starts when {name} says yes.</b></p><p className="row"><ActButton act={endMatch.bind(null, name)}>Take it back</ActButton></p></>
        ) : stand.following && stand.follows_me ? <p className="row"><ActButton className="button" act={askMatch.bind(null, name)}>Ask {name}</ActButton></p>
          : <>
              <p>This works once you follow each other. {stand.following ? `${name} doesn't follow you yet.` : stand.follows_me ? `${name} follows you already.` : ""}</p>
              {!stand.following && <p className="row"><FollowButton name={name} on={false} /></p>}
            </>}
    </div>
  );

  const titles = await bothWant(name);
  const turn = Math.min(Math.max(Math.trunc(Number(query.pick)) || 0, 0), 9999);
  const order = titles.length ? shuffle(titles, 7) : []; // stepping through one order, so nothing repeats until everything has had a turn
  const pick = turn ? order[(turn - 1) % order.length] : undefined;
  const cards = titles.map((t) => ({ type: t.media_type, id: t.tmdb_id, name: t.name, poster: t.poster_path, backdrop: null, year: t.year, rating: null }));
  const stop = <p className="row part"><ActButton act={endMatch.bind(null, name)} sure={`Stop picking with ${name}? You'll both stop seeing this page. They won't be told.`}>Stop picking together</ActButton></p>;
  if (!titles.length) return (
    <div className="wrap">
      <p>{back}</p>
      <h1>Nothing on both lists yet</h1>
      <p>When you and {name} both add the same film or show to your want lists, it shows up here.</p>
      <p className="row"><Link className="button" href="/browse">Browse films and TV</Link><Link className="button quiet" href="/seen?show=want">Your want list</Link></p>
      {stop}
    </div>
  );
  return (
    <div className="wrap">
      <p>{back}</p>
      <h1>You and {name} both want to watch</h1>
      {pick && (
        <article className="tonight-pick">
          <Link href={`/${pick.media_type}/${pick.tmdb_id}`} tabIndex={-1} aria-hidden="true"><Poster path={pick.poster_path} name={pick.name} size={500} eager /></Link>
          <div>
            <p className="why">How about…</p>
            <h2><Link href={`/${pick.media_type}/${pick.tmdb_id}`}>{pick.name}</Link></h2>
            <p className="meta">{pick.year && <span>{pick.year}</span>}{pick.media_type === "tv" && <span>TV</span>}</p>
            <div className="actions"><Link className="button" href={`/${pick.media_type}/${pick.tmdb_id}`}>Details and where to watch</Link></div>
          </div>
        </article>
      )}
      {titles.length > 1 && <p className="row"><Link className={pick ? "button quiet" : "button"} href={`/user/${name}/together?pick=${turn + 1}`} scroll={false}><Icon name="again" />{pick ? "Pick another" : "Pick one for us"}</Link></p>}
      <section className={pick ? "part" : undefined}><h2>{titles.length === 1 ? "1 title" : `${titles.length}${titles.length === 500 ? "+" : ""} titles`}</h2><Grid cards={cards} seen={await seenAmong(cards)} /></section>
      {stop}
    </div>
  );
}
