"use client";
import Link from "next/link";
import { askForRoom, type Spot } from "@/app/room-actions";
import type { RoomState } from "@/lib/rooms";
import { ActButton } from "./act-button";
import { Icon } from "./icon";

/** Right after marking something as seen: its room, or how close the room is to opening. */
export function AfterSeen({ spot, room, needed }: { spot: Spot; room?: RoomState; needed: number }) {
  const state = room?.state ?? "gathering", left = Math.max(1, needed - (room?.asks ?? 0));
  const about = spot.episode === null ? "it" : `episode ${spot.episode}`;
  if (state === "closed" || state === "locked") return null;
  return (
    <div className="after-seen" role="status">
      <Icon name="chat" size={24} />
      {state === "open" ? <><p><b>Talk about {about}.</b> The room is open.</p><Link className="button small" href={`/room/${room!.room_id}`}>Go to the room</Link></>
        : room?.asked ? <p><b>You&apos;ve asked for the room.</b> {left} more {left === 1 ? "person" : "people"} and it opens.</p>
        : <><p><b>Want to talk about {about}?</b> {left === 1 ? "You'd be the one who opens the room." : `The room opens when ${left} more people ask.`}</p><ActButton className="button small" act={() => askForRoom(spot)}>Ask for its room</ActButton></>}
    </div>
  );
}
