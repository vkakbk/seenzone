import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Grid, StepPager } from "@/components/grid";
import { parsePage } from "@/lib/filters";
import { mySeen } from "@/lib/seen";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "My list" };
const SIZE = 48;

export default async function SeenPage({ searchParams }: PageProps<"/seen">) {
  const page = parsePage(await searchParams);
  if (browseOnly()) redirect("/");
  if (!(await getViewer())) redirect("/signin?next=/seen");
  const rows = await mySeen(SIZE + 1, (page - 1) * SIZE);
  const items = rows.slice(0, SIZE);
  return (
    <div className="wrap">
      <h1>My list</h1>
      {items.length ? (
        <Grid
          cards={items.map((r) => ({ type: r.media_type, id: r.tmdb_id, name: r.name, poster: r.poster_path, backdrop: null, year: r.year, rating: null }))}
          seen={new Map(items.map((r) => [`${r.media_type}:${r.tmdb_id}`, r.items]))} />
      ) : <p>{page > 1 ? "That's the end of your list." : "Nothing here yet."} <Link href="/browse">Find something you&apos;ve watched</Link> and mark it seen.</p>}
      <StepPager page={page} more={rows.length > SIZE} href={(p) => `/seen?page=${p}`} />
    </div>
  );
}
