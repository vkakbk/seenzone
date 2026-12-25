import { io } from "next/cache";
import { Featured } from "@/components/featured";
import { FilterBar } from "@/components/filter-bar";
import { Grid, Pager } from "@/components/grid";
import { SearchBox } from "@/components/search-box";
import { TmdbProblem } from "@/components/tmdb-problem";
import { browseOnly } from "@/lib/env";
import { browseHref, parseFilters, type Filters } from "@/lib/filters";
import { seenAmong } from "@/lib/seen";
import { browse, filterOptions, type FilterOptions } from "@/lib/tmdb";

function heading(f: Filters, options: FilterOptions): string {
  const place = f.region && options.countries.find((c) => c.value === f.region)?.label;
  const lead = { hot: "Hot", latest: "Latest", top: "Top rated" }[f.sort];
  if (f.region) return `${lead} in cinemas in ${place ?? f.region}`;
  return `${lead} ${f.type === "tv" ? "shows" : "films"}`;
}

export default async function Home({ searchParams }: PageProps<"/">) {
  const filters = parseFilters(await searchParams);
  await io();
  let data;
  try {
    data = await Promise.all([browse(filters), filterOptions()]);
  } catch (error) {
    data = { error };
  }

  return (
    <>
      <section className="hero">
        <h1>What did you just watch?</h1>
        <SearchBox />
      </section>
      <div className="wrap">
        {!browseOnly() && browseHref(filters, filters.page) === browseHref(parseFilters({}), 1) && <Featured />}
        {"error" in data ? <TmdbProblem error={data.error} /> : (
          <>
            <FilterBar key={browseHref(filters, 1)} filters={filters} options={data[1]} thisYear={new Date().getFullYear()} />
            <h2>{heading(filters, data[1])}</h2>
            {data[0].cards.length ? <Grid cards={data[0].cards} seen={await seenAmong(data[0].cards)} />
              : <p>Nothing matches all of those filters. Remove one or two and try again.</p>}
            <Pager page={filters.page} pages={data[0].pages} href={(p) => browseHref(filters, p)} />
          </>
        )}
      </div>
    </>
  );
}
