"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { setSeen } from "@/app/actions";
import { localToday } from "@/lib/dates";
import type { Night } from "@/lib/nights";
import type { RoomState } from "@/lib/rooms";
import { AfterSeen } from "./after-seen";
import { RoomDoor } from "./room-door";
import { Spoiler } from "./spoiler";

type Episode = { number: number; name: string; overview: string; airDate: string | null; runtime: number | null; out: boolean };

export function Episodes({ id, season, episodes, initial, signedIn, canTrack, rooms, superadmin, again, nights, children }: {
  id: number; season: number; episodes: Episode[]; initial: number[]; signedIn: boolean; canTrack: boolean;
  rooms: { needed: number; rooms: RoomState[] } | null; superadmin: boolean;
  again: number; nights: { episode: number; list: Night[]; rows: React.ReactNode }[]; children?: React.ReactNode;
}) {
  const [seen, setLocal] = useState(() => new Set(initial));
  const [fresh, setFresh] = useState<number | null>(null); // the last episode marked just now
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const out = episodes.filter((e) => e.out).map((e) => e.number);
  const all = out.length > 0 && out.every((n) => seen.has(n));

  const save = (numbers: number[], value: boolean) => {
    if (!value && again && !confirm("This also removes the other times you watched it. Go ahead?")) return;
    start(async () => {
    setError("");
    const result = await setSeen({ type: "tv", id, season, episodes: numbers, seen: value, day: localToday() })
      .catch(() => ({ error: "That didn't save. Check your connection and try again." }));
    if (result.error) return setError(result.error);
    setFresh(value ? Math.max(...numbers) : null);
    setLocal((old) => {
      const next = new Set(old);
      numbers.forEach((n) => (value ? next.add(n) : next.delete(n)));
      return next;
    });
    });
  };

  return (
    <div>
      {canTrack && <div className="row">
        {!signedIn ? <Link className="button big" href={`/signin?next=${encodeURIComponent(`/tv/${id}?season=${season}`)}`}>Sign in to track episodes</Link>
          : out.length > 0 && (
            <>
              <button type="button" className="button big" disabled={busy} onClick={() => save(out, !all)}>
                {all ? "Unmark the season" : out.length === episodes.length ? "Mark the whole season seen" : "Mark everything out so far"}
              </button>
              <span>{seen.size} of {episodes.length} seen</span>
              <a className="button quiet" href="#reviews">Reviews</a>
            </>
          )}
      </div>}
      <p role="alert" className="error">{error}</p>
      {children}
      <ol className="episodes">
        {episodes.map((e) => {
          const done = seen.has(e.number);
          return (
            <li key={e.number}>
              <span className="num">{e.number}</span>
              <div>
                <h3>{e.name}</h3>
                <p className="meta"><span>{e.airDate ?? "No date yet"}</span>{e.runtime ? <span>{e.runtime} min</span> : null}</p>
                {e.overview && (done ? <p>{e.overview}</p> : <Spoiler label={`episode ${e.number}`}>{e.overview}</Spoiler>)}
                {rooms && fresh === e.number && done ? <AfterSeen spot={{ type: "tv", id, season, episode: e.number }} room={rooms.rooms.find((r) => r.episode_number === e.number)} needed={rooms.needed} />
                  : rooms && <RoomDoor spot={{ type: "tv", id, season, episode: e.number }} room={rooms.rooms.find((r) => r.episode_number === e.number)} needed={rooms.needed} seen={done} signedIn={signedIn} superadmin={superadmin} nights={nights.find((n) => n.episode === e.number)?.list ?? []}>{nights.find((n) => n.episode === e.number)?.rows}</RoomDoor>}
              </div>
              {signedIn && (e.out || done ? (
                <button type="button" className="button quiet" aria-pressed={done} aria-label={`${done ? "✓ Seen" : "Seen it"}: episode ${e.number}`} disabled={busy} onClick={() => save([e.number], !done)}>
                  {done ? "✓ Seen" : "Seen it"}
                </button>
              ) : <span className="hint">Not out yet</span>)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
