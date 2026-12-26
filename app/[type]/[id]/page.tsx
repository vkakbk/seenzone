import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { feature } from "@/app/people-actions";
import { ActForm } from "@/components/act-form";
import { AddToList } from "@/components/add-to-list";
import { Episodes } from "@/components/episodes";
import { Grid } from "@/components/grid";
import { Highlights } from "@/components/highlights";
import { Hero } from "@/components/hero";
import { Icon, Score } from "@/components/icon";
import { CastAndCrew, Face } from "@/components/people";
import { Nights } from "@/components/nights";
import { Poster } from "@/components/poster";
import { Reviews } from "@/components/reviews";
import { RoomDoor } from "@/components/room-door";
import { WatchDates } from "@/components/watch-dates";
import { Series } from "@/components/series";
import { SeenButton } from "@/components/seen-button";
import { Stars } from "@/components/stars";
import { TmdbProblem } from "@/components/tmdb-problem";
import { Trailer } from "@/components/trailer";
import { FavouriteButton, WantButton } from "@/components/want-button";
import { WhereToWatch } from "@/components/where-to-watch";
import { myDates } from "@/lib/diary";
import { myCountry } from "@/lib/country";
import { isOut, type MediaType, type Params } from "@/lib/filters";
import { featured, isAdmin } from "@/lib/people";
import { isFavourite, myWants } from "@/lib/profiles";
import { listsFor } from "@/lib/lists";
import { nights as nightsOf } from "@/lib/nights";
import { titleScore } from "@/lib/ratings";
import { roomStates } from "@/lib/rooms";
import { seenAmong, seenEpisodes } from "@/lib/seen";
import { share, tall, wide } from "@/lib/share";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";
import { filterOptions, getSeason, getTitle, TmdbError } from "@/lib/tmdb";

const load = cache(async (type: string, id: string) => {
  if ((type !== "movie" && type !== "tv") || !/^[1-9]\d{0,8}$/.test(id)) return { missing: true as const };
  try {
    const [title, options] = await Promise.all([getTitle(type as MediaType, Number(id)), filterOptions()]);
    return { title, options };
  } catch (error) {
    if (error instanceof TmdbError && error.kind === "missing") return { missing: true as const };
    return { error };
  }
});

export async function generateMetadata({ params }: PageProps<"/[type]/[id]">): Promise<Metadata> {
  const { type, id } = await params;
  const data = await load(type, id);
  if (!("title" in data) || !data.title) return { title: "Not found" };
  const t = data.title;
  return share(`${t.name}${t.year ? ` (${t.year})` : ""}`, t.overview || `See who's in it, where to watch it and what people think of it.`, wide(t.backdrop) ?? tall(t.poster));
}

async function Season({ id, seasons, query }: { id: number; seasons: { number: number; name: string }[]; query: Params }) {
  const chosen = String(query.season ?? "");
  if (!seasons.length) return <p>No episodes are listed yet.</p>;
  const season = seasons.find((s) => String(s.number) === chosen) ?? seasons.find((s) => s.number > 0) ?? seasons[0];
  let episodes;
  try {
    episodes = await getSeason(id, season.number);
  } catch (error) {
    return <TmdbProblem error={error} />;
  }
  await io();
  const now = new Date();
  const [viewer, seen, rooms, dates, nights] = await Promise.all([getViewer(), seenEpisodes(id, season.number), browseOnly() ? null : roomStates("tv", id, season.number), browseOnly() ? null : myDates("tv", id, season.number), browseOnly() ? [] : nightsOf({ type: "tv", id, season: season.number })]);
  const planned = Map.groupBy(nights, (n) => n.episode_number!);
  return (
    <>
    <section>
      <h2>Episodes</h2>
      <nav className="seasons" aria-label="Seasons">
        {seasons.map((s) => (
          <Link key={s.number} href={`/tv/${id}?season=${s.number}`} scroll={false} aria-current={s.number === season.number ? "page" : undefined}>{s.name}</Link>
        ))}
      </nav>
      <Episodes key={`${viewer?.id}-${season.number}`} id={id} season={season.number} signedIn={!!viewer} canTrack={!browseOnly()} initial={seen} rooms={rooms} superadmin={viewer?.role === "superadmin"}
        episodes={episodes.map((e) => ({ ...e, out: isOut(e.airDate, now) }))} again={dates?.again.length ?? 0} nights={[...planned].map(([episode, list]) => ({ episode, list, rows: <Nights list={list} /> }))}>{dates && <WatchDates type="tv" id={id} season={season.number} dates={dates} />}</Episodes>
    </section>
    {!browseOnly() && <Highlights type="tv" id={id} season={season.number} />}
    {!browseOnly() && <Reviews type="tv" id={id} season={season.number} name={season.name} seen={seen.length > 0} query={query} />}
    </>
  );
}

export default async function TitlePage({ params, searchParams }: PageProps<"/[type]/[id]">) {
  const { type, id } = await params;
  const data = await load(type, id);
  if ("missing" in data) notFound();
  if ("error" in data) return <div className="wrap"><TmdbProblem error={data.error} /></div>;

  const { title: t, options } = data;
  const film = t.type === "movie";
  const [viewer, seen, rooms, query, country, ours, wants, favourite, lists, dates, nights] = await Promise.all([
    getViewer(), seenAmong([t, ...t.similar]), film && !browseOnly() ? roomStates("movie", t.id, null) : null, searchParams as Promise<Params>, myCountry(), browseOnly() ? null : titleScore(t.type, t.id, null),
    browseOnly() ? null : myWants(), browseOnly() ? false : isFavourite(t.type, t.id), browseOnly() ? [] : listsFor(t.type, t.id), film && !browseOnly() ? myDates("movie", t.id, null) : null, film && !browseOnly() ? nightsOf({ type: "movie", id: t.id, season: null }) : [],
  ]);
  await io();
  const onHome = isAdmin(viewer?.role) ? (await featured()).some((f) => f.media_type === t.type && f.tmdb_id === t.id) : null;
  const label = (list: { value: string; label: string }[], v: string) => list.find((o) => o.value === v)?.label ?? v;
  const seenIt = seen.has(`${t.type}:${t.id}`);
  const room = rooms?.rooms[0];

  return (
    <>
      <Hero backdrop={t.backdrop}>
        <article className="title">
          <div className="frame"><Poster path={t.poster} name={t.name} size={500} eager /></div>
          <h1>{t.name}</h1>
          <div className="facts">
            <p className="meta">
              <span>{t.year ?? "No date"}</span>
              {t.runtime ? <span>{Math.floor(t.runtime / 60)}h {t.runtime % 60}m</span> : null}
              {ours?.score && <Score value={ours.score} by={`on Seenzone (${ours.people} ratings)`} />}
              <Score value={t.rating} by="on TMDB" />
            </p>
            <div className="actions">
              {film && !browseOnly() && <SeenButton key={viewer?.id} id={t.id} initial={seenIt} signedIn={!!viewer} out={isOut(t.released, new Date())} again={dates?.again.length} rooms={rooms} />}
              {room?.state === "open" ? <Link className="button quiet" href={`/room/${room.room_id}`}><Icon name="chat" />Join the chat</Link>
                : rooms && room?.state !== "closed" && <a className="button quiet" href="#room"><Icon name="chat" />Chat room</a>}
              {!browseOnly() && (seenIt ? <FavouriteButton type={t.type} id={t.id} name={t.name} on={favourite} /> : <WantButton type={t.type} id={t.id} name={t.name} on={!!wants?.has(`${t.type}:${t.id}`)} signedIn={!!viewer} />)}
              {viewer && <AddToList type={t.type} id={t.id} name={t.name} lists={lists} />}
              {t.trailer && <Trailer video={t.trailer} title={t.name} />}
            </div>
            {dates && <WatchDates type="movie" id={t.id} season={null} dates={dates} />}
            {film && ours && viewer && seenIt && <Stars key={`stars-${viewer.id}`} type="movie" id={t.id} season={null} name={t.name} initial={ours.mine} />}
            <p className="blurb">{t.overview || "TMDB has no description for this one yet."}</p>
            {t.madeBy.length > 0 && <ul className="makers">{t.madeBy.map((m) => <li key={m.id}><Link href={`/person/${m.id}`} prefetch={false}><Face person={m} size={48} /><span><span>{film ? "Directed by" : "Created by"} </span><b>{m.name}</b></span></Link></li>)}</ul>}
            <ul className="tags" aria-label="Find similar">
              {t.genres.map((g) => <li key={g.id}><Link href={`/browse?type=${t.type}&genre=${g.id}`}>{g.name}</Link></li>)}
              <li><Link href={`/browse?type=${t.type}&language=${t.language}`}>{label(options.languages, t.language)}</Link></li>
              {t.countries.map((c) => <li key={c}><Link href={`/browse?type=${t.type}&country=${c}`}>{label(options.countries, c)}</Link></li>)}
            </ul>
            {onHome !== null && <ActForm act={feature}><input type="hidden" name="type" value={t.type} /><input type="hidden" name="id" value={t.id} /><button className="button quiet" name="on" value={onHome ? "no" : "yes"}>{onHome ? "Take off the home page" : "Feature on the home page"}</button></ActForm>}
          </div>
        </article>
      </Hero>
      <div className="wrap stack">
        <div className="columns">
          <aside>
            {rooms && <RoomDoor spot={{ type: "movie", id: t.id, season: null, episode: null }} room={room} needed={rooms.needed} seen={seenIt} signedIn={!!viewer} superadmin={viewer?.role === "superadmin"} nights={nights}><Nights list={nights} /></RoomDoor>}
            <WhereToWatch places={t.watch} homepage={t.homepage} country={country} countries={options.countries} />
            {t.trailer && <Trailer video={t.trailer} title={t.name} picture={t.backdrop} />}
          </aside>
          <div className="stack">
            <CastAndCrew type={t.type} id={t.id} cast={t.cast} crew={t.crew} />
            {!film && <Season id={t.id} seasons={t.seasons} query={query} />}
            {film && !browseOnly() && <Highlights type="movie" id={t.id} season={null} />}
            {film && !browseOnly() && <Reviews type="movie" id={t.id} season={null} name={t.name} seen={seenIt} query={query} />}
          </div>
        </div>
        {t.series && <Suspense fallback={null}><Series id={t.series} /></Suspense>}
        {t.similar.length > 0 && <section><h2>More like this</h2><Grid cards={t.similar} seen={seen} shelf /></section>}
      </div>
    </>
  );
}
