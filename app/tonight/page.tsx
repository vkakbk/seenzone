import type { Metadata } from "next";
import Link from "next/link";
import { Grid } from "@/components/grid";
import { Icon, Score } from "@/components/icon";
import { Poster } from "@/components/poster";
import { TmdbProblem } from "@/components/tmdb-problem";
import { TonightForm } from "@/components/tonight-form";
import { Trailer } from "@/components/trailer";
import { WantButton } from "@/components/want-button";
import { myCountry } from "@/lib/country";
import { browseOnly } from "@/lib/env";
import { pickTonight, type Pick } from "@/lib/pick";
import { myWants } from "@/lib/profiles";
import { myServices } from "@/lib/services";
import { getViewer } from "@/lib/supabase";
import { filterOptions, streamingServices } from "@/lib/tmdb";
import { askHref, parseAsk } from "@/lib/tonight";

export const metadata: Metadata = { title: "What should I watch tonight?" };

const andMore = (names: string[]) => (names.length > 2 ? `${names.slice(0, 2).join(", ")} and more` : names.join(" and "));
const note = (p: Pick) => [p.why, p.where.length ? `On ${andMore(p.where)}` : ""].filter(Boolean).join(". ");

export default async function Tonight({ searchParams }: PageProps<"/tonight">) {
  const [params, saved, country, viewer] = await Promise.all([searchParams, myServices(), myCountry(), getViewer()]);
  const ask = parseAsk(params, saved);
  let data;
  try {
    data = await Promise.all([streamingServices(country), filterOptions(), ask.go ? pickTonight(ask, country) : null, browseOnly() ? null : myWants()]);
  } catch (error) {
    data = { error };
  }
  if ("error" in data) return <div className="wrap"><h1>What should I watch tonight?</h1><TmdbProblem error={data.error} /></div>;
  const [services, options, picks, wants] = data;
  const form = <TonightForm key={askHref(ask, 1) + country} ask={ask} services={services} country={country} countries={options.countries} />;
  if (!picks) return <div className="wrap"><h1>What should I watch tonight?</h1><p>A few quick questions, then a few picks{viewer ? ", starting with your want list" : ""}.</p>{form}</div>;

  const [top, ...more] = picks;
  if (!top) return (
    <div className="wrap"><h1>Nothing fits all of that</h1><p>Try more time, another mood, or fewer limits on where to watch.</p>{form}</div>
  );
  const t = top.title, minutes = t.type === "movie" ? t.runtime : t.episodeLength;
  return (
    <div className="wrap">
      <h1>Tonight, how about…</h1>
      <article className="tonight-pick">
        <Link href={`/${t.type}/${t.id}`} tabIndex={-1} aria-hidden="true"><Poster path={t.poster} name={t.name} size={500} eager /></Link>
        <div>
          <p className="why">{top.why}</p>
          <h2><Link href={`/${t.type}/${t.id}`}>{t.name}</Link></h2>
          <p className="meta">
            {t.year && <span>{t.year}</span>}
            {minutes ? <span>{minutes >= 60 ? `${Math.floor(minutes / 60)}h ` : ""}{minutes % 60}m{t.type === "tv" ? " an episode" : ""}</span> : null}
            <span>{t.genres.slice(0, 2).map((g) => g.name).join(", ")}</span>
            <Score value={t.rating} by="on TMDB" />
          </p>
          <p>{t.overview}</p>
          {top.where.length > 0 && <p><b>On {top.where.join(", ")}</b></p>}
          <div className="actions">
            <Link className="button" href={`/${t.type}/${t.id}`}>Details</Link>
            {t.trailer && <Trailer video={t.trailer} title={t.name} />}
            {!browseOnly() && <WantButton type={t.type} id={t.id} name={t.name} on={!!wants?.has(`${t.type}:${t.id}`)} signedIn={!!viewer} />}
          </div>
        </div>
      </article>
      <p className="row"><Link className="button quiet" href={askHref(ask, ask.go + 1)}><Icon name="again" />Show me something else</Link></p>
      {more.length > 0 && <section className="part"><h2>Or one of these</h2><Grid cards={more.map((p) => ({ type: p.title.type, id: p.title.id, name: p.title.name, poster: p.title.poster, backdrop: null, year: p.title.year, rating: p.title.rating, note: note(p) }))} seen={new Map()} /></section>}
      <details className="part"><summary>Change your answers</summary>{form}</details>
      <p className="hint part">Where to watch comes from <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a>, through TMDB, for {options.countries.find((c) => c.value === country)?.label ?? country}.</p>
    </div>
  );
}
