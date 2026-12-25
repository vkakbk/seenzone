"use client";
import { modMessage } from "@/app/room-actions";
import { ActButton } from "./act-button";

export function MessageDecisions({ id, held }: { id: number; held: boolean }) {
  return (
    <div className="row">
      <ActButton className="button" act={() => modMessage(id, "approve")}>{held ? "Approve" : "Keep it up"}</ActButton>
      <ActButton act={() => modMessage(id, "remove")}>Remove</ActButton>
      <ActButton act={() => modMessage(id, "mute_hour")}>Mute 1 hour</ActButton>
      <ActButton act={() => modMessage(id, "mute_day")}>Mute 1 day</ActButton>
    </div>
  );
}
