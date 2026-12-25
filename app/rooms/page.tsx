import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Poster } from "@/components/poster";
import { Unblock } from "@/components/unblock";
import { When } from "@/components/when";
import { browseOnly } from "@/lib/env";
import { placeName } from "@/lib/place";
import { myAsks, myBlocks, openRooms, type Ask } from "@/lib/rooms";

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

export default async function RoomsPage() {
  if (browseOnly()) redirect("/");
  const [open, asks, blocks] = await Promise.all([openRooms(), myAsks(), myBlocks()]);
  return (
    <div className="wrap">
      <h1>Rooms</h1>
      {open.length ? (
        <ul className="grid">
          {open.map((r) => (
            <li key={r.id}>
              <Link href={`/room/${r.id}`} className="card">
                <span className="frame"><Poster path={r.poster_path} name={r.title} size={342} /></span>
                <span className="name">{placeName(r)}</span>
                <span className="meta">{r.last_message ? <span>Last message <When at={r.last_message} /></span> : <span>Just opened</span>}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p>No rooms are open right now. Mark something as seen, then ask for its room on its page.</p>}
      {asks.length > 0 && <section className="rooms-part"><h2>You asked for</h2><ul className="plain-list">{asks.map((a) => <Asked key={a.id} a={a} />)}</ul></section>}
      {blocks.length > 0 && <section className="rooms-part"><h2>People you&apos;ve blocked</h2><ul className="plain-list">{blocks.map((b) => <li key={b.username}><span>{b.username}</span><Unblock username={b.username} /></li>)}</ul></section>}
    </div>
  );
}
