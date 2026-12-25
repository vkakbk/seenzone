import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { askTaste, endTaste } from "@/app/follow-actions";
import { ActButton } from "@/components/act-button";
import { AskFriend } from "@/components/ask-friend";
import { Icon } from "@/components/icon";
import { Poster } from "@/components/poster";
import { browseOnly } from "@/lib/env";
import { howWeStand, tasteWith, type BothRated } from "@/lib/follows";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Compare taste", robots: { index: false } };

function Ratings({ items, name }: { items: BothRated[]; name: string }) {
  return (
    <ul className="versus">
      {items.map((t) => (
        <li key={`${t.type}${t.id}-${t.season}`}>
          <Poster path={t.poster} name={t.name} size={342} />
          <span><Link href={`/${t.type}/${t.id}${t.season === null ? "" : `?season=${t.season}`}`}><b>{t.name}</b></Link>{t.season !== null && <span className="hint">Season {t.season}</span>}
            <span className="pair"><span>You <b>{t.mine}</b></span><span>{name} <b>{t.theirs}</b></span></span></span>
        </li>
      ))}
    </ul>
  );
}

export default async function TastePage({ params }: PageProps<"/user/[name]/taste">) {
  if (browseOnly()) redirect("/");
  const [{ name }, viewer] = await Promise.all([params, getViewer()]);
  if (!/^[a-z0-9_]{3,20}$/.test(name)) notFound();
  if (!viewer) redirect(`/signin?next=/user/${name}/taste`);
  const stand = viewer.username === name ? null : await howWeStand(name);
  if (!stand) notFound();
  const taste = stand.taste === "on" ? await tasteWith(name) : null;
  const back = <p><Link href={`/user/${name}`} className="button quiet small back"><Icon name="left" size={18} />{name}</Link></p>;
  if (!taste) return (
    <div className="wrap">
      {back}
      <h1>Compare taste with {name}</h1>
      <div className="prose"><p>You&apos;ll each see how the other rated the titles you&apos;ve <b>both</b> rated, and how alike that makes you. Nothing else from your ratings is shown. Either of you can stop at any time, and unfollowing or blocking stops it too.</p></div>
      <AskFriend name={name} stand={stand} state={stand.taste} asked="asked to compare taste." yes="Yes, compare" blocked="You've blocked them, so you can't compare." ask={askTaste} end={endTaste} />
    </div>
  );
  const stop = <p className="row part"><ActButton act={endTaste.bind(null, name)} sure={`Stop comparing with ${name}? You'll both stop seeing this page. They won't be told.`}>Stop comparing</ActButton></p>;
  if (taste.percent === null) return (
    <div className="wrap">
      {back}
      <h1>Not enough to go on yet</h1>
      <p>You and {name} have both rated {taste.rated === 0 ? "nothing" : taste.rated === 1 ? "1 title" : `${taste.rated} titles`} so far. It takes 5.</p>
      <p className="row"><Link className="button" href="/seen">Rate what you&apos;ve seen</Link></p>
      {stop}
    </div>
  );
  return (
    <div className="wrap stack">
      <header>
        {back}
        <h1>You and {name} are {taste.percent}% alike</h1>
        <div className="alike" aria-hidden="true"><span style={{ width: `${taste.percent}%` }} /></div>
        <p>You&apos;ve both rated {taste.rated} titles, and your ratings are {Number(taste.apart) === 0 ? "exactly the same" : `${taste.apart} apart on average, out of 10`}.</p>
      </header>
      {taste.love.length > 0 && <section><h2>You both rate these highly</h2><Ratings items={taste.love} name={name} /></section>}
      <section><h2>Where you differ most</h2>{taste.differ.length ? <Ratings items={taste.differ} name={name} /> : <p>Nowhere worth arguing about: you&apos;re never more than 1 apart.</p>}</section>
      {stop}
    </div>
  );
}
