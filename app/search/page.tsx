import type { Metadata } from "next";
import Link from "next/link";
import { Grid, Pager } from "@/components/grid";
import { Icon } from "@/components/icon";
import { Rows } from "@/components/people";
import { SearchBox } from "@/components/search-box";
import { TmdbProblem } from "@/components/tmdb-problem";
import { parsePage } from "@/lib/filters";
import { seenAmong } from "@/lib/seen";
import { search } from "@/lib/tmdb";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const params = await searchParams;
  const q = String(params.q ?? "").trim().slice(0, 100);
  if (!q) return <div className="wrap search-page"><h1>Search</h1><SearchBox id="search" /><p>Find any film, show, actor or director by name.</p><p className="actions"><Link className="button quiet" href="/browse"><Icon name="filter" />Browse with filters</Link><Link className="button quiet" href="/tonight"><Icon name="moon" />What should I watch tonight?</Link></p></div>;
  const page = parsePage(params);
  let data;
  try {
    data = await search(q, page);
  } catch (error) {
    data = { error };
  }
  const people = "error" in data ? [] : data.all.flatMap((h) => (h.kind === "person" ? [h.person] : []));
  // Whichever kind the best match is goes on top.
  const peopleFirst = !("error" in data) && data.all[0]?.kind === "person";
  const who = people.length > 0 && (
    <section className="found-people">
      <h2 className="small">People</h2>
      <Rows people={people.slice(0, 5)} />
      {people.length > 5 && <details><summary>{people.length - 5} more {people.length === 6 ? "person" : "people"}</summary><Rows people={people.slice(5)} /></details>}
    </section>
  );
  return (
    <div className="wrap search-page">
      <SearchBox value={q} id="search" />
      {"error" in data ? <TmdbProblem error={data.error} /> : (
        <>
          <h1 className="results">Results for “{q}”</h1>
          {peopleFirst && who}
          {people.length > 0 && data.cards.length > 0 && <h2 className="small">Films and shows</h2>}
          {data.cards.length ? <Grid cards={data.cards} seen={await seenAmong(data.cards)} />
            : people.length === 0 && <><p>No films, shows or people {data.pages > page ? "on this page" : "found"}. Check the spelling, or try the original title.</p><p><Link className="button quiet" href="/browse"><Icon name="filter" />Browse with filters</Link></p></>}
          {!peopleFirst && who}
          <Pager page={page} pages={data.pages} href={(p) => `/search?${new URLSearchParams({ q, page: String(p) })}`} />
        </>
      )}
    </div>
  );
}
