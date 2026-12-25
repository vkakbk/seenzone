import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Nights } from "@/components/nights";
import { beenCard, openCard, RoomCards, seenCard, withShowings, worldwide } from "@/components/room-cards";
import { Unblock } from "@/components/unblock";
import { browseOnly } from "@/lib/env";
import { nights } from "@/lib/nights";
import { placeName } from "@/lib/place";
import { myAsks, myBlocks, myRooms, openRooms, roomsBeen, type Ask, type OpenRoom } from "@/lib/rooms";
import { TmdbError } from "@/lib/tmdb";

export const metadata: Metadata = { title: "Rooms" };

function Asked({ a }: { a: Ask }) {
  const title = `/${a.media_type}/${a.tmdb_id}${a.season_number === null ? "" : `?season=${a.season_number}`}`;
  const inside = a.state === "open" || a.state === "locked";
  return (
    <li>
      <Link href={inside ? `/room/${a.id}` : title}>{placeName(a)}</Link>
      <span className="hint">{a.is_news ? <b className="badge">It&apos;s open</b> : inside ? "Open" : `${a.asks} of ${a.needed} asked`}</span>
    </li>
  );
}

/** The rooms still work when the film database doesn't. */
async function Worldwide({ open }: { open: OpenRoom[] }) {
  let cards;
  try {
    cards = await worldwide(open);
  } catch (error) {
    if (error instanceof TmdbError) return null;
    throw error;
  }
  if (!cards.length) return null;
  return (
    <section>
      <h2>Rooms waiting to open</h2>
      <p>What everyone is watching today, around the world. A film&apos;s room opens once enough people who&apos;ve seen it ask.</p>
      <RoomCards cards={cards} />
    </section>
  );
}

export default async function RoomsPage() {
  if (browseOnly()) redirect("/");
  const [open, asked, blocks, seen, planned, been] = await Promise.all([openRooms(), myAsks(), myBlocks(), myRooms(), nights(), roomsBeen()]);
  // One that has opened moves up to the open rooms, unless it's news to you.
  const asks = asked.filter((a) => a.is_news || a.state !== "open");
  const mine = seen.filter((r) => !been.some((b) => b.id === r.id));
  return (
    <div className="wrap stack">
      <h1>Rooms</h1>
      {planned.length > 0 && <section><h2>Room nights</h2><p>A time to talk about something together. The room opens for it if enough people are coming.</p><Nights list={planned} named /></section>}
      {been.length > 0 && <section><h2>Your rooms</h2><RoomCards cards={await withShowings(been.map(beenCard))} /></section>}
      {mine.length > 0 && <section><h2>For what you&apos;ve seen</h2><RoomCards cards={await withShowings(mine.map(seenCard))} /></section>}
      <section>
        <h2>Trending now</h2>
        {open.length ? <RoomCards cards={await withShowings(open.map(openCard))} />
          : <p>No rooms are open right now. Mark something as seen, then ask for its room on its page.</p>}
      </section>
      {asks.length > 0 && <section><h2>You asked for</h2><ul className="plain-list">{asks.map((a) => <Asked key={a.id} a={a} />)}</ul></section>}
      <Suspense fallback={null}><Worldwide open={open} /></Suspense>
      {blocks.length > 0 && <section><h2>People you&apos;ve blocked</h2><ul className="plain-list">{blocks.map((b) => <li key={b.username}><span>{b.username}</span><Unblock username={b.username} /></li>)}</ul></section>}
    </div>
  );
}
