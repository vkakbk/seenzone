import Link from "next/link";
import { nights } from "@/lib/nights";
import { placeName } from "@/lib/place";
import { asksNeeded, filmRooms, myRooms, openRooms, roomsBeen, type BeenRoom, type MyRoom, type OpenRoom, showingsOn } from "@/lib/rooms";
import { trending, type Card } from "@/lib/tmdb";
import { Nights } from "./nights";
import { Poster } from "./poster";
import { Shelf } from "./shelf";

type RoomCard = { key: string; href: string; name: string; poster: string | null; state: string; line: string; open: boolean };

const talking = (r: OpenRoom) => {
  if (r.people_today) return `${r.people_today} ${r.people_today === 1 ? "person" : "people"} talking today`;
  return r.last_message ? "Quiet today" : "Just opened. Say the first word";
};
export const openCard = (r: OpenRoom): RoomCard => ({
  key: `room:${r.id}`, href: `/room/${r.id}`, name: placeName(r), poster: r.poster_path, state: "Open now", line: talking(r), open: true,
});

/** A room you've been in, and how much was said since. */
export const beenCard = (r: BeenRoom): RoomCard => ({
  key: `room:${r.id}`, href: `/room/${r.id}`, name: placeName(r), poster: r.poster_path, open: true,
  state: r.unread ? `${r.unread > 99 ? "99+" : r.unread} new` : "Open now", line: r.unread ? "Since you were last here" : "You're all caught up",
});

/** A room for something you've seen. One that isn't open yet leads to the page where you can ask. */
export const seenCard = (r: MyRoom): RoomCard => (r.state === "open"
  ? { key: `room:${r.id}`, href: `/room/${r.id}`, name: placeName(r), poster: r.poster_path, state: "Open now", line: r.people_today ? `${r.people_today} ${r.people_today === 1 ? "person" : "people"} talking today` : "You've seen it, so go straight in", open: true }
  : { key: `room:${r.id}`, href: r.season_number === null ? `/movie/${r.tmdb_id}#room` : `/tv/${r.tmdb_id}?season=${r.season_number}`, name: placeName(r), poster: r.poster_path, state: `${r.asks} of ${r.needed} asked`, line: "You've seen it. Ask too, and it opens sooner", open: false });

/** Says so on the cards of rooms that are watching together. */
export async function withShowings(cards: RoomCard[]): Promise<RoomCard[]> {
  const on = await showingsOn();
  if (!on.size) return cards;
  return cards.map((c) => {
    const s = c.key.startsWith("room:") ? on.get(Number(c.key.slice(5))) : undefined;
    return s ? { ...c, line: `${s.clock < 0 ? "About to watch it together" : "Watching it together now"}. ${s.people} ${s.people === 1 ? "person is" : "people are"} in` } : c;
  });
}

/** Titles trending around the world today, and how close each one's room is. Leaves out rooms already open. */
export async function worldwide(open: OpenRoom[]): Promise<RoomCard[]> {
  const [titles, needed] = await Promise.all([trending("all", "day"), asksNeeded()]);
  if (needed === null) return [];
  const rooms = new Map((await filmRooms(titles.filter((t) => t.type === "movie").map((t) => t.id))).map((r) => [r.tmdb_id, r]));
  const opened = new Set(open.map((r) => `${r.media_type}:${r.tmdb_id}`));
  return titles.filter((t) => t.type === "tv" || !opened.has(`movie:${t.id}`)).map((t: Card) => {
    const room = t.type === "movie" ? rooms.get(t.id) : undefined;
    return {
      key: `${t.type}:${t.id}`, href: `/${t.type}/${t.id}`, name: t.name, poster: t.poster, open: false,
      state: t.type === "tv" ? "A room for every episode" : room?.state === "locked" ? "Read only" : `${room?.asks ?? 0} of ${needed} asked`,
      line: t.type === "tv" ? "Pick an episode to start one" : room?.state === "locked" ? "A moderator has locked it" : room?.asks ? `${needed - room.asks} more and it opens` : "Seen it? Be the first to ask",
    };
  });
}

export function RoomCards({ cards, shelf, label }: { cards: RoomCard[]; shelf?: boolean; label?: string }) {
  const tiles = cards.map((c) => (
    <li key={c.key}>
      <Link href={c.href} className="room-card">
        <Poster path={c.poster} name={c.name} size={342} />
        <span>
          <b>{c.name}</b>
          <span className={c.open ? "live" : "state"}>{c.state}</span>
          <span className="line-text">{c.line}</span>
        </span>
      </Link>
    </li>
  ));
  return shelf ? <Shelf kind="room-cards" label={label}>{tiles}</Shelf> : <ul className="room-cards" aria-label={label}>{tiles}</ul>;
}

/** "People are talking", for the home page. */
export async function RoomShelf() {
  const [open, mine, planned, been] = await Promise.all([openRooms(), myRooms(), nights(), roomsBeen()]);
  // Rooms with something new for you come first, then what you've seen, then whatever is busiest.
  const used = new Set<string>(), once = (c: RoomCard) => { const at = c.open ? c.href : `${c.name}`; return !used.has(at) && !!used.add(at); };
  const cards = await withShowings([...been.filter((r) => r.unread).slice(0, 4).map(beenCard), ...mine.slice(0, 4).map(seenCard), ...open.map(openCard), ...(await worldwide(open))].filter(once).slice(0, 10));
  if (!cards.length) return null;
  return (
    <section>
      <div className="head"><h2>People are talking</h2><Link className="button quiet small" href="/rooms">All rooms</Link></div>
      <Nights list={planned.slice(0, 2)} named />
      <RoomCards cards={cards} shelf label="Rooms" />
    </section>
  );
}
