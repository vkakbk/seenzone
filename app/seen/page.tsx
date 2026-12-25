import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Grid, StepPager } from "@/components/grid";
import { UpNextPage } from "@/components/up-next";
import { ForYouPage } from "@/components/for-you";
import { parsePage } from "@/lib/filters";
import { myWantList } from "@/lib/profiles";
import { mySeen } from "@/lib/seen";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "My list" };
const SIZE = 48;

export default async function SeenPage({ searchParams }: PageProps<"/seen">) {
  const params = await searchParams;
  const page = parsePage(params), wanting = params.show === "want", next = params.show === "next", ideas = params.show === "for-you";
  if (browseOnly()) redirect("/");
  if (!(await getViewer())) redirect(`/signin?next=${encodeURIComponent(wanting ? "/seen?show=want" : next ? "/seen?show=next" : ideas ? "/seen?show=for-you" : "/seen")}`);
  const from = (page - 1) * SIZE;
  const [rows, wants] = await Promise.all([wanting || next || ideas ? [] : mySeen(SIZE + 1, from), wanting ? myWantList(SIZE + 1, from) : []]);
  const items = rows.slice(0, SIZE);
  return (
    <div className="wrap">
      <h1>My list</h1>
      <nav className="seasons" aria-label="Show">
        <Link href="/seen" aria-current={wanting || next || ideas ? undefined : "page"}>Seen</Link>
        <Link href="/seen?show=next" aria-current={next ? "page" : undefined}>Up next</Link>
        <Link href="/seen?show=want" aria-current={wanting ? "page" : undefined}>Want to watch</Link>
        <Link href="/seen?show=for-you" aria-current={ideas ? "page" : undefined}>For you</Link>
      </nav>
      {next ? <UpNextPage /> : ideas ? <ForYouPage /> : wanting ? (
        wants.length ? <Grid cards={wants.slice(0, SIZE)} seen={new Map()} />
          : <><p>{page > 1 ? "That's the end of your list." : "Nothing here yet. Press the bookmark on a poster to add it."}</p><p><Link className="button" href="/browse">Find something to watch</Link></p></>
      ) : items.length ? (
        <>
        <p><Link className="button quiet small" href="/import">Bring in your history</Link></p>
        <Grid
          cards={items.map((r) => ({ type: r.media_type, id: r.tmdb_id, name: r.name, poster: r.poster_path, backdrop: null, year: r.year, rating: null }))}
          seen={new Map(items.map((r) => [`${r.media_type}:${r.tmdb_id}`, r.items]))} />
        </>
      ) : <><p>{page > 1 ? "That's the end of your list." : "Nothing here yet. Mark things as seen and they show up here."}</p><p><Link className="button" href="/browse">Find something you&apos;ve watched</Link> <Link className="button quiet" href="/import">Bring in your history</Link></p></>}
      {!next && !ideas && <StepPager page={page} more={rows.length > SIZE || wants.length > SIZE} href={(p) => `/seen?${wanting ? "show=want&" : ""}page=${p}`} />}
    </div>
  );
}
