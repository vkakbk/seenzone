"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { askForRoom, openRoom, type Spot } from "@/app/room-actions";
import type { Night } from "@/lib/nights";
import type { RoomState } from "@/lib/rooms";
import { ActButton } from "./act-button";
import { PlanNight } from "./night";

type Props = { spot: Spot; room?: RoomState; needed: number; seen: boolean; signedIn: boolean; superadmin: boolean; nights: Night[]; children?: React.ReactNode };

function OpenNow({ spot }: { spot: Spot }) {
  const router = useRouter();
  return (
    <ActButton label={spot.episode === null ? undefined : `Open the room for episode ${spot.episode} now`} act={async () => {
      const r = await openRoom(spot);
      if (r.room) router.push(`/room/${r.room}`);
      return r;
    }}>{spot.episode === null ? "Open it now" : "Open a room now"}</ActButton>
  );
}

/** Asking for a chat room, or going in. Small for an episode, bigger for a film. */
export function RoomDoor({ spot, room, needed, seen, signedIn, superadmin, nights, children }: Props) {
  const film = spot.episode === null;
  const state = room?.state ?? "gathering";
  const asks = room?.asks ?? 0;
  const about = film ? undefined : `episode ${spot.episode}`;
  const waiting = state === "gathering" || state === "quiet";
  if (state === "closed") return film ? <section className="panel door"><h2>Chat room</h2><p>A moderator has closed this room.</p></section> : null;

  const enter = room && state !== "gathering" && (
    <Link href={`/room/${room.room_id}`} className={state === "open" ? "button" : "button quiet"} aria-label={about && `${state === "open" ? "Enter" : "Read"} the room for ${about}`}>
      {state === "open" ? "Enter the room" : "Read the room"}
    </Link>
  );
  const ask = waiting && signedIn && seen && !room?.asked && (
    <ActButton className={film ? "button" : "button quiet"} label={about && `Ask for a room for ${about}`} act={() => askForRoom(spot)}>{film ? "Ask for the room" : "Ask for a room"}</ActButton>
  );
  const canPlan = signedIn && seen && state !== "locked" && nights.length < 3;
  const count = `${asks} of ${needed} asked`;

  if (!film) {
    if (!enter && !ask && !superadmin && !asks && !nights.length) return null;
    return (
      <>
      <div className="door-row row">
        {enter}{ask}
        {waiting && room?.asked && <span className="hint">You asked for a room</span>}
        {waiting && (asks > 0 || ask) && <span className="hint">{count}</span>}
        {waiting && superadmin && <OpenNow spot={spot} />}
        {canPlan && (room?.asked || !waiting) && <PlanNight spot={spot} about={about} />}
      </div>
      {children}
      </>
    );
  }
  return (
    <section className="panel door" id="room">
      <h2>Chat room</h2>
      {state === "open" && <p>It&apos;s open. Anyone can join, and there will be spoilers.</p>}
      {state === "locked" && <p>A moderator has locked this room. You can read it but not post.</p>}
      {waiting && (
        <>
          <p>{state === "quiet" ? `This room went quiet. It reopens when ${needed} people ask again.` : `It opens by itself when ${needed} people who've seen the film ask for it.`}</p>
          {needed <= 20 && <div className="seats" aria-hidden="true">{Array.from({ length: needed }, (_, i) => <span key={i} data-taken={i < asks} />)}</div>}
          <p><b>{count}</b></p>
        </>
      )}
      <div className="row">
        {enter}{ask}
        {waiting && superadmin && <OpenNow spot={spot} />}
      </div>
      {waiting && (!signedIn ? <p><Link className="button quiet" href={`/signin?next=/movie/${spot.id}`}>Sign in to ask</Link></p>
        : room?.asked ? <p className="after-ask">✓ You&apos;ve asked. &ldquo;Rooms&rdquo; at the top will show a number when it opens.</p>
        : !seen && <p className="hint">Mark the film as seen to ask.</p>)}
      {children}
      {canPlan && <PlanNight spot={spot} />}
    </section>
  );
}
