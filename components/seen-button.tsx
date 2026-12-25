"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { setSeen } from "@/app/actions";
import { localToday } from "@/lib/dates";
import type { RoomState } from "@/lib/rooms";
import { AfterSeen } from "./after-seen";

export function SeenButton({ id, initial, signedIn, out, quiet, again = 0, rooms }: { id: number; initial: boolean; signedIn: boolean; out: boolean; quiet?: boolean; again?: number; rooms?: { needed: number; rooms: RoomState[] } | null }) {
  const [seen, setLocal] = useState(initial);
  const [fresh, setFresh] = useState(false); // marked just now, on this page
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  if (!out && !seen) return <p className="hint">Not out yet. You can mark it once it&apos;s released.</p>;
  if (!signedIn) return <Link className="button" href={`/signin?next=/movie/${id}`}>Sign in to mark it seen</Link>;
  const toggle = () => {
    if (seen && again && !confirm("This also removes the other times you watched it. Go ahead?")) return;
    start(async () => {
    setError("");
    const result = await setSeen({ type: "movie", id, seen: !seen, day: localToday() }).catch(() => ({ error: "That didn't save. Check your connection and try again." }));
    if (result.error) setError(result.error);
    else { setLocal(!seen); setFresh(!seen); }
    });
  };
  return (
    <div>
      <button type="button" className={quiet || seen ? "button quiet" : "button"} aria-pressed={seen} disabled={busy} onClick={toggle}>
        {busy ? "Saving…" : seen ? "✓ Seen" : "Mark as seen"}
      </button>
      {seen && !busy && <span className="after">Press again to undo</span>}
      <p role="alert" className="error">{error}</p>
      {fresh && seen && rooms && <AfterSeen spot={{ type: "movie", id, season: null, episode: null }} room={rooms.rooms[0]} needed={rooms.needed} />}
    </div>
  );
}
