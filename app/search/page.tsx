import type { Metadata } from "next";
import Link from "next/link";
import { Grid, Pager } from "@/components/grid";
import { SearchBox } from "@/components/search-box";
import { TmdbProblem } from "@/components/tmdb-problem";
import { parsePage } from "@/lib/filters";
import { seenAmong } from "@/lib/seen";
import { search } from "@/lib/tmdb";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const params = await searchParams;
  const q = String(params.q ?? "").trim().slice(0, 100);
  if (!q) return <div className="wrap search-page"><h1>Search</h1><SearchBox id="search" /><p>Find any film or show by name. Or <Link href="/browse">browse with filters</Link>.</p></div>;
  const page = parsePage(params);
  let data;
  try {
    data = await search(q, page);
  } catch (error) {
    data = { error };
  }
  return (
    <div className="wrap search-page">
      <SearchBox value={q} id="search" />
      {"error" in data ? <TmdbProblem error={data.error} /> : (
        <>
          <h1 className="results">Results for “{q}”</h1>
          {data.cards.length ? <Grid cards={data.cards} seen={await seenAmong(data.cards)} />
            : <p>No films or shows {data.pages > page ? "on this page" : "found"}. Check the spelling, or try the original title.</p>}
          <Pager page={page} pages={data.pages} href={(p) => `/search?${new URLSearchParams({ q, page: String(p) })}`} />
        </>
      )}
    </div>
  );
}
