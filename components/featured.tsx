import Link from "next/link";
import { isOut } from "@/lib/filters";
import { featured } from "@/lib/people";
import { roomStates } from "@/lib/rooms";
import { seenAmong } from "@/lib/seen";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";
import { getTitle, TmdbError, type Card } from "@/lib/tmdb";
import { Hero } from "./hero";
import { Icon, Score } from "./icon";
import { myWants } from "@/lib/profiles";
import { SeenButton } from "./seen-button";
import { WantButton } from "./want-button";

/** The first of these TMDB still has. One missing title shouldn't take the home page down. */
async function firstFound(list: Pick<Card, "type" | "id">[]) {
  for (const { type, id } of list) {
    try {
      return await getTitle(type, id);
    } catch (error) {
      if (!(error instanceof TmdbError)) throw error;
    }
  }
  return null;
}

/** One big title at the top of the home page: the one staff picked, or else the hottest film. */
export async function BigOne({ hottest }: { hottest?: Card }) {
  const picked = browseOnly() ? [] : await featured();
  const t = await firstFound([...picked.map((p) => ({ type: p.media_type, id: p.tmdb_id })), ...(hottest ? [hottest] : [])]);
  if (!t) return null;
  const other = picked.find((p) => p.media_type !== t.type || p.tmdb_id !== t.id);
  const film = t.type === "movie";
  const [viewer, seen, wants, rooms] = await Promise.all([getViewer(), seenAmong([t]), browseOnly() ? null : myWants(), film && !browseOnly() ? roomStates("movie", t.id, null) : null]);
  const room = rooms?.rooms[0]?.state === "open" ? rooms.rooms[0].room_id : null;
  const page = `/${t.type}/${t.id}`;
  return (
    <Hero backdrop={t.backdrop} tall>
      <div className="big-one">
        {viewer || browseOnly() ? <p className="lead">What did you just watch?</p> : <p className="lead pitch">Track what you watch, write one honest review, and talk it over with people who&apos;ve seen it too.</p>}
        <h1>{t.name}</h1>
        <p className="meta">
          {t.year && <span>{t.year}</span>}
          {t.runtime && film ? <span>{Math.floor(t.runtime / 60)}h {t.runtime % 60}m</span> : null}
          {t.genres[0] && <span>{t.genres[0].name}</span>}
          <Score value={t.rating} by="on TMDB" />
        </p>
        <p className="blurb">{t.overview}</p>
        <div className="actions">
          {room && <Link className="button" href={`/room/${room}`}><Icon name="chat" />Enter the room</Link>}
          {film && viewer && isOut(t.released, new Date()) && <SeenButton key={`${viewer.id}-${t.id}`} id={t.id} initial={seen.size > 0} signedIn out quiet={!!room} rooms={rooms} />}
          {wants && !seen.size && <WantButton type={t.type} id={t.id} name={t.name} on={wants.has(`${t.type}:${t.id}`)} signedIn />}
          <Link className={room || viewer ? "button quiet" : "button"} href={page}>{room || viewer ? "Details" : "Seen it? Say so"}</Link>
        </div>
        {other && <p className="also">Also big right now: <Link href={`/${other.media_type}/${other.tmdb_id}`}>{other.title}</Link></p>}
      </div>
    </Hero>
  );
}
