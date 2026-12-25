import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { feature } from "@/app/people-actions";
import { ActForm } from "@/components/act-form";
import { Episodes } from "@/components/episodes";
import { Poster } from "@/components/poster";
import { Reviews } from "@/components/reviews";
import { RoomDoor } from "@/components/room-door";
import { SeenButton } from "@/components/seen-button";
import { TmdbProblem } from "@/components/tmdb-problem";
import { isOut, type MediaType, type Params } from "@/lib/filters";
import { featured, isAdmin } from "@/lib/people";
import { roomStates } from "@/lib/rooms";
import { seenAmong, seenEpisodes } from "@/lib/seen";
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
  return { title: "title" in data && data.title ? data.title.name : "Not found" };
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
  const [viewer, seen, rooms] = await Promise.all([getViewer(), seenEpisodes(id, season.number), browseOnly() ? null : roomStates("tv", id, season.number)]);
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
        episodes={episodes.map((e) => ({ ...e, out: isOut(e.airDate, now) }))} />
    </section>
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
  const [viewer, seen, rooms, query] = await Promise.all([getViewer(), film ? seenAmong([t]) : null, film && !browseOnly() ? roomStates("movie", t.id, null) : null, searchParams as Promise<Params>]);
  await io();
  const onHome = isAdmin(viewer?.role) ? (await featured()).some((f) => f.media_type === t.type && f.tmdb_id === t.id) : null;
  const label = (list: { value: string; label: string }[], v: string) => list.find((o) => o.value === v)?.label ?? v;

  return (
    <div className="wrap">
      <article className="title">
        <div className="frame"><Poster path={t.poster} name={t.name} size={500} eager /></div>
        <div>
          <h1>{t.name}</h1>
          <p className="meta">
            <span>{t.year ?? "No date"}</span>
            {t.runtime ? <span>{Math.floor(t.runtime / 60)}h {t.runtime % 60}m</span> : null}
            {t.rating ? <span>★ {t.rating.toFixed(1)} on TMDB</span> : null}
          </p>
          <ul className="tags" aria-label="Find similar">
            {t.countries.map((c) => <li key={c}><Link href={`/?type=${t.type}&country=${c}`}>{label(options.countries, c)}</Link></li>)}
            <li><Link href={`/?type=${t.type}&language=${t.language}`}>{label(options.languages, t.language)}</Link></li>
            {t.genres.map((g) => <li key={g.id}><Link href={`/?type=${t.type}&genre=${g.id}`}>{g.name}</Link></li>)}
          </ul>
          {film && !browseOnly() && <SeenButton key={viewer?.id} id={t.id} initial={!!seen?.size} signedIn={!!viewer} out={isOut(t.released, new Date())} />}
          {onHome !== null && <ActForm act={feature}><input type="hidden" name="type" value={t.type} /><input type="hidden" name="id" value={t.id} /><button className="button quiet" name="on" value={onHome ? "no" : "yes"}>{onHome ? "Take off the home page" : "Feature on the home page"}</button></ActForm>}
          <p>{t.overview || "TMDB has no description for this one yet."}</p>
          {t.madeBy.length > 0 && <p><b>{film ? "Directed by" : "Created by"}</b> {t.madeBy.join(", ")}</p>}
          {t.cast.length > 0 && (
            <>
              <h2 className="small">Cast</h2>
              <ul className="cast">{t.cast.map((c, i) => <li key={`${c.id}-${i}`}><b>{c.name}</b>{c.character && <span>{c.character}</span>}</li>)}</ul>
            </>
          )}
        </div>
      </article>
      {!film && <Season id={t.id} seasons={t.seasons} query={query} />}
      {rooms && <RoomDoor spot={{ type: "movie", id: t.id, season: null, episode: null }} room={rooms.rooms[0]} needed={rooms.needed} seen={!!seen?.size} signedIn={!!viewer} superadmin={viewer?.role === "superadmin"} />}
      {film && !browseOnly() && <Reviews type="movie" id={t.id} season={null} name={t.name} seen={!!seen?.size} query={query} />}
    </div>
  );
}
