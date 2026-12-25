"use client";
import { modRoom, switchRooms } from "@/app/room-actions";
import type { RoomStatus } from "@/lib/rooms";
import { ActButton } from "./act-button";

const PACES = [[2, "Normal"], [10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"]] as const;

export function RoomControls({ id, state, slow }: { id: number; state: RoomStatus; slow: number }) {
  return (
    <div className="row">
      {state !== "closed" && (
        <label className="pace">Slow mode{" "}
          <select value={slow} onChange={(e) => modRoom(id, "slow", Number(e.target.value)).then((r) => { if (r.error) alert(r.error); })}>
            {!PACES.some(([s]) => s === slow) && <option value={slow}>{slow} seconds</option>}
            {PACES.map(([s, label]) => <option key={s} value={s}>{label}</option>)}
          </select>
        </label>
      )}
      {(state === "locked" || state === "closed") && <ActButton act={() => modRoom(id, "reopen")}>{state === "locked" ? "Unlock" : "Reopen"}</ActButton>}
      {state === "open" && <ActButton act={() => modRoom(id, "lock")}>Lock</ActButton>}
      {state !== "closed" && <ActButton act={() => modRoom(id, "close")} sure="Close this room? Everyone will be sent out and nobody can read it until it's reopened.">Close</ActButton>}
    </div>
  );
}

export function MainSwitch({ on }: { on: boolean }) {
  return (
    <ActButton className={on ? "button quiet" : "button"} act={() => switchRooms(!on)} sure={on ? "Turn every chat room off, for everyone?" : undefined}>
      {on ? "Turn all rooms off" : "Turn rooms back on"}
    </ActButton>
  );
}
