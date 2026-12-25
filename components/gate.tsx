"use client";
import { acceptWarning } from "@/app/room-actions";
import { ActButton } from "./act-button";

export function Gate({ room, name, back }: { room: number; name: string; back: string }) {
  return (
    <section className="gate" aria-labelledby="gate-title">
      <div>
        <h1 id="gate-title">Spoilers ahead</h1>
        <p>You haven&apos;t marked <b>{name}</b> as seen. People in this room talk about everything that happens, including the ending.</p>
        <div className="row">
          <a className="button big" href={back}>Take me back</a>
          <ActButton className="button big plainish" act={() => acceptWarning(room)}>Spoil it, let me in</ActButton>
        </div>
      </div>
    </section>
  );
}
