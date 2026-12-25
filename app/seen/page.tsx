import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Diary } from "@/components/diary";
import { Grid, StepPager } from "@/components/grid";
import { UpNextPage } from "@/components/up-next";
import { ForYouPage } from "@/components/for-you";
import { ListTiles } from "@/components/list-tiles";
import { isMonth, thisMonth } from "@/lib/dates";
import { listsOf } from "@/lib/lists";
import { parsePage } from "@/lib/filters";
import { myWantList } from "@/lib/profiles";
import { mySeen } from "@/lib/seen";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "My list" };
const SIZE = 48;
const SHOWS = [{ key: "", name: "Seen" }, { key: "diary", name: "Diary" }, { key: "next", name: "Up next" }, { key: "want", name: "Want to watch" }, { key: "lists", name: "Lists" }, { key: "for-you", name: "For you" }];

async function MyLists({ username }: { username: string }) {
  const lists = await listsOf(username);
  return (
    <>
      {!lists.length && <p>Group films and shows any way you like, such as &quot;Best heist films&quot;. Keep a list to yourself, or share it on your profile.</p>}
      <p><Link className="button" href="/list/new">New list</Link></p>
      <ListTiles lists={lists} mine />
    </>
  );
}

export default async function SeenPage({ searchParams }: PageProps<"/seen">) {
  const params = await searchParams;
  const page = parsePage(params), show = SHOWS.find((s) => s.key === params.show)?.key ?? "";
  const wanting = show === "want", paged = !show || wanting;
  if (browseOnly()) redirect("/");
  const viewer = await getViewer();
  if (!viewer) redirect(`/signin?next=${encodeURIComponent(show ? `/seen?show=${show}` : "/seen")}`);
  const from = (page - 1) * SIZE;
  const [rows, wants] = await Promise.all([show ? [] : mySeen(SIZE + 1, from), wanting ? myWantList(SIZE + 1, from) : []]);
  await io();
  const items = rows.slice(0, SIZE), { now, latest } = thisMonth();
  return (
    <div className="wrap">
      <h1>My list</h1>
      <nav className="seasons" aria-label="Show">
        {SHOWS.map((s) => <Link key={s.key} href={s.key ? `/seen?show=${s.key}` : "/seen"} aria-current={s.key === show ? "page" : undefined}>{s.name}</Link>)}
      </nav>
      {show === "next" ? <UpNextPage /> : show === "diary" ? <Diary month={isMonth(params.m) && params.m <= latest ? params.m : now} now={now} latest={latest} /> : show === "for-you" ? <ForYouPage /> : show === "lists" ? <MyLists username={viewer.username} /> : wanting ? (
        wants.length ? <Grid cards={wants.slice(0, SIZE)} seen={new Map()} />
          : <><p>{page > 1 ? "That's the end of your list." : "Nothing here yet. Press the bookmark on a poster to add it."}</p><p><Link className="button" href="/browse">Find something to watch</Link></p></>
      ) : items.length ? (
        <>
        <p className="row"><Link className="button quiet small" href="/year">Your year</Link><Link className="button quiet small" href="/import">Bring in your history</Link></p>
        <Grid
          cards={items.map((r) => ({ type: r.media_type, id: r.tmdb_id, name: r.name, poster: r.poster_path, backdrop: null, year: r.year, rating: null }))}
          seen={new Map(items.map((r) => [`${r.media_type}:${r.tmdb_id}`, r.items]))} />
        </>
      ) : <><p>{page > 1 ? "That's the end of your list." : "Nothing here yet. Mark things as seen and they show up here."}</p><p><Link className="button" href="/browse">Find something you&apos;ve watched</Link> <Link className="button quiet" href="/import">Bring in your history</Link></p></>}
      {paged && <StepPager page={page} more={rows.length > SIZE || wants.length > SIZE} href={(p) => `/seen?${wanting ? "show=want&" : ""}page=${p}`} />}
    </div>
  );
}
