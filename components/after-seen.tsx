"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { askForRoom, type Spot } from "@/app/room-actions";
import type { RoomState } from "@/lib/rooms";
import { ActButton } from "./act-button";
import { Icon } from "./icon";

const STAYS = 12_000; // long enough to read twice; the same choice stays on the page after it goes

/** Right after marking something as seen: a message over the page that leads to its room, or to asking for one. */
export function AfterSeen({ spot, room, needed }: { spot: Spot; room?: RoomState; needed: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const [held, setHeld] = useState(false); // the mouse or the keyboard is on it
  const state = room?.state ?? "gathering", left = Math.max(1, needed - (room?.asks ?? 0)), asked = !!room?.asked;
  const about = spot.episode === null ? "it" : `episode ${spot.episode}`;
  const show = !gone && state !== "closed" && state !== "locked";

  useEffect(() => { if (show) box.current?.showPopover(); }, [show]);
  useEffect(() => {
    if (!show || held) return;
    const timer = setTimeout(() => setGone(true), STAYS);
    return () => clearTimeout(timer);
  }, [show, held, state, asked]);

  if (!show) return null;
  return (
    <div ref={box} popover="manual" className="toast" role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false); }} onKeyDown={(e) => { if (e.key === "Escape") setGone(true); }}>
      <Icon name={asked && state !== "open" ? "check" : "chat"} size={24} />
      {state === "open" ? <><p><b>Talk about {about}.</b> The room is open.</p><Link className="button small" href={`/room/${room!.room_id}`}>Enter the room</Link></>
        : asked ? <p><b>You&apos;ve asked for the room.</b> {left} more {left === 1 ? "person" : "people"} and it opens.</p>
        : <><p><b>Want to talk about {about}?</b> {left === 1 ? "You'd be the one who opens the room." : `The room opens when ${left} more people ask.`}</p><ActButton className="button small" act={() => askForRoom(spot)}>Ask for the room</ActButton></>}
      <button type="button" className="toast-close" aria-label="Close this message" onClick={() => setGone(true)}><Icon name="cross" size={18} /></button>
    </div>
  );
}
