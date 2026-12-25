import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { Grid, Pager } from "@/components/grid";
import { TmdbProblem } from "@/components/tmdb-problem";
import { browseHref, parseFilters, type Filters } from "@/lib/filters";
import { seenAmong } from "@/lib/seen";
import { myCountry } from "@/lib/country";
import { myServices } from "@/lib/services";
import { getViewer } from "@/lib/supabase";
import { browse, browseUnseen, filterOptions, streamingServices, type FilterOptions } from "@/lib/tmdb";

export const metadata: Metadata = { title: "Browse" };

function heading(f: Filters, options: FilterOptions): string {
  const place = f.region && options.countries.find((c) => c.value === f.region)?.label;
  const lead = { hot: "Hot", latest: "Latest", top: "Top rated" }[f.sort];
  if (f.region) return `${lead} in cinemas in ${place ?? f.region}`;
  return `${lead} ${f.type === "tv" ? "shows" : "films"}`;
}

export default async function Browse({ searchParams }: PageProps<"/browse">) {
  const [filters, country, mine, viewer] = await Promise.all([searchParams.then(parseFilters), myCountry(), myServices(), getViewer()]);
  await io();
  const watching = { country, mine };
  let data;
  try {
    data = await Promise.all([filters.hide && viewer ? browseUnseen(filters, watching, seenAmong) : browse(filters, watching), filterOptions(), streamingServices(country)]);
  } catch (error) {
    data = { error };
  }
  if ("error" in data) return <div className="wrap"><h1>Browse</h1><TmdbProblem error={data.error} /></div>;
  const place = data[1].countries.find((c) => c.value === country)?.label ?? country, services = data[2].map((s) => ({ value: s.id, label: s.name }));
  // A service from another country's list, or an old link, still gets a name.
  if (filters.on && filters.on !== "mine" && !services.some((s) => s.value === filters.on)) services.push({ value: filters.on, label: `Service ${filters.on}` });
  const on = filters.on === "mine" ? services.filter((s) => mine.includes(s.value)).map((s) => s.label).join(", ") : services.find((s) => s.value === filters.on)?.label;
  return (
    <div className="wrap">
      <h1>{heading(filters, data[1])}</h1>
      <FilterBar key={browseHref(filters, 1)} filters={filters} options={data[1]} thisYear={new Date().getFullYear()} services={services} place={place} mine={mine.length > 0} signedIn={!!viewer} />
      {on && <p className="hint credit">Streaming on {on} in {place}. From <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a>, through TMDB.</p>}
      {data[0].cards.length ? <Grid cards={data[0].cards} seen={await seenAmong(data[0].cards)} />
        : filters.hide && viewer && data[0].pages ? <p>You&apos;ve seen everything on this page. Try the next one.</p> : <><p>Nothing matches all of those filters. Remove one or two and try again.</p><p><Link className="button" href={filters.type === "tv" ? "/browse?type=tv" : "/browse"}>Clear filters</Link></p></>}
      <Pager page={filters.page} pages={data[0].pages} href={(p) => browseHref(filters, p)} />
    </div>
  );
}
