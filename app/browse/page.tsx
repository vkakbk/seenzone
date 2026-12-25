import type { Metadata } from "next";
import { io } from "next/cache";
import { FilterBar } from "@/components/filter-bar";
import { Grid, Pager } from "@/components/grid";
import { TmdbProblem } from "@/components/tmdb-problem";
import { browseHref, parseFilters, type Filters } from "@/lib/filters";
import { seenAmong } from "@/lib/seen";
import { browse, filterOptions, type FilterOptions } from "@/lib/tmdb";

export const metadata: Metadata = { title: "Browse" };

function heading(f: Filters, options: FilterOptions): string {
  const place = f.region && options.countries.find((c) => c.value === f.region)?.label;
  const lead = { hot: "Hot", latest: "Latest", top: "Top rated" }[f.sort];
  if (f.region) return `${lead} in cinemas in ${place ?? f.region}`;
  return `${lead} ${f.type === "tv" ? "shows" : "films"}`;
}

export default async function Browse({ searchParams }: PageProps<"/browse">) {
  const filters = parseFilters(await searchParams);
  await io();
  let data;
  try {
    data = await Promise.all([browse(filters), filterOptions()]);
  } catch (error) {
    data = { error };
  }
  if ("error" in data) return <div className="wrap"><h1>Browse</h1><TmdbProblem error={data.error} /></div>;
  return (
    <div className="wrap">
      <h1>{heading(filters, data[1])}</h1>
      <FilterBar key={browseHref(filters, 1)} filters={filters} options={data[1]} thisYear={new Date().getFullYear()} />
      {data[0].cards.length ? <Grid cards={data[0].cards} seen={await seenAmong(data[0].cards)} />
        : <p>Nothing matches all of those filters. Remove one or two and try again.</p>}
      <Pager page={filters.page} pages={data[0].pages} href={(p) => browseHref(filters, p)} />
    </div>
  );
}
