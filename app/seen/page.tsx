import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Diary } from "@/components/diary";
import { Grid, Pager } from "@/components/grid";
import { ListBar } from "@/components/list-bar";
import { Pills } from "@/components/pills";
import { UpNextPage } from "@/components/up-next";
import { Icon } from "@/components/icon";
import { ForYouPage } from "@/components/for-you";
import { ListTiles } from "@/components/list-tiles";
import { dayText, isMonth, thisMonth } from "@/lib/dates";
import { listsOf } from "@/lib/lists";
import { listHref, parseList } from "@/lib/my-list";
import { myWantList } from "@/lib/profiles";
import { mySeen, type SeenItem } from "@/lib/seen";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "My list" };
const SIZE = 48, FEW = 20; // with a short list, bringing in a history is worth offering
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
  const show = SHOWS.find((s) => s.key === params.show)?.key ?? "";
  const wanting = show === "want", kind = wanting ? "want" : "seen", view = parseList(params, kind), { page } = view;
  if (browseOnly()) redirect("/");
  const viewer = await getViewer();
  if (!viewer) redirect(`/signin?next=${encodeURIComponent(show ? `/seen?show=${show}` : "/seen")}`);
  const from = (page - 1) * SIZE;
  const [items, wants] = await Promise.all([show ? [] : mySeen(SIZE, from, view), wanting ? myWantList(SIZE, from, view) : null]);
  await io();
  const { now, latest } = thisMonth(), total = wants?.total ?? items[0]?.total ?? 0, searching = !!(view.q || view.type);
  // Past the end, perhaps after taking things off. Start again from the front.
  if ((!show || wanting) && page > 1 && !total) redirect(listHref(kind, { ...view, page: 1 }));
  const note = (r: SeenItem) => (view.sort === "watched" ? (r.last_watched ? `Watched ${dayText(r.last_watched)}` : "No date") : r.rating ? `You gave it ${r.rating}` : undefined);
  const found = <><ListBar kind={kind} view={view} /><p className="hint" role="status">{total ? `${total.toLocaleString("en")} ${view.type === "movie" ? (total === 1 ? "film" : "films") : view.type === "tv" ? (total === 1 ? "show" : "shows") : total === 1 ? "title" : "films and shows"}${view.q ? ` matching “${view.q}”` : ""}` : `Nothing on this list matches${view.q ? ` “${view.q}”` : ""}. Check the spelling, or press Clear to see everything.`}</p></>;
  return (
    <div className="wrap">
      <div className="head"><h1>My list</h1><span className="row">{!show && !searching && total > 0 && total < FEW && <Link className="button quiet small" href="/import">Bring in your history</Link>}<Link className="button quiet small" href="/year?y=all"><Icon name="poll" size={18} />Your stats</Link></span></div>
      <Pills label="Show" items={SHOWS.map((s) => ({ href: s.key ? `/seen?show=${s.key}` : "/seen", name: s.name, on: s.key === show }))} />
      {show === "next" ? <UpNextPage /> : show === "diary" ? <Diary month={isMonth(params.m) && params.m <= latest ? params.m : now} now={now} latest={latest} /> : show === "for-you" ? <ForYouPage /> : show === "lists" ? <MyLists username={viewer.username} /> : wants ? (
        total || searching ? <>{found}<Grid cards={wants.cards} seen={new Map()} /></>
          : <><p>Nothing here yet. Press the bookmark on a poster to add it.</p><p><Link className="button" href="/browse">Find something to watch</Link></p></>
      ) : total || searching ? (
        <>
        {found}
        <Grid
          cards={items.map((r) => ({ type: r.media_type, id: r.tmdb_id, name: r.name, poster: r.poster_path, backdrop: null, year: r.year, rating: null, note: note(r) }))}
          seen={new Map(items.map((r) => [`${r.media_type}:${r.tmdb_id}`, r.items]))} />
        </>
      ) : <><p>Nothing here yet. Mark things as seen and they show up here.</p><p className="actions"><Link className="button" href="/browse">Find something you&apos;ve watched</Link><Link className="button quiet" href="/import">Bring in your history</Link></p></>}
      <Pager page={page} pages={Math.ceil(total / SIZE)} href={(p) => listHref(kind, { ...view, page: p })} />
    </div>
  );
}
