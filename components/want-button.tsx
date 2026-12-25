"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { setFavourite, setWant } from "@/app/list-actions";
import type { MediaType } from "@/lib/filters";
import { Icon } from "./icon";

type Props = { type: MediaType; id: number; name: string; on: boolean };

function useToggle(on: boolean, save: (on: boolean) => Promise<{ error?: string }>) {
  const [shown, show] = useOptimistic(on);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const toggle = () => start(async () => {
    show(!shown);
    const r = await save(!shown).catch(() => ({ error: "That didn't save. Check your connection." }));
    setError(r.error ?? "");
  });
  return { shown, error, busy, toggle };
}

/** The bookmark on a poster. */
export function WantMark({ type, id, name, on }: Props) {
  const { shown, error, busy, toggle } = useToggle(on, (v) => setWant(type, id, v));
  return (
    <>
      <button type="button" className="want-mark" aria-pressed={shown} aria-label={`Want to watch ${name}`} title={shown ? "On your list" : "Want to watch"} disabled={busy} onClick={toggle}><span><Icon name="list" size={19} /></span></button>
      <span role="alert" className="want-error">{error}</span>
    </>
  );
}

export function WantButton({ type, id, name, on, signedIn }: Props & { signedIn: boolean }) {
  const { shown, error, busy, toggle } = useToggle(on, (v) => setWant(type, id, v));
  if (!signedIn) return <Link className="button quiet" href={`/signin?next=/${type}/${id}`}><Icon name="list" />Want to watch</Link>;
  return (
    <div>
      <button type="button" className="button quiet" aria-pressed={shown} aria-label={`Want to watch ${name}`} disabled={busy} onClick={toggle}><Icon name="list" />{shown ? "On your list" : "Want to watch"}</button>
      <p role="alert" className="error">{error}</p>
    </div>
  );
}

export function FavouriteButton({ type, id, name, on }: Props) {
  const { shown, error, busy, toggle } = useToggle(on, (v) => setFavourite(type, id, v));
  return (
    <div>
      <button type="button" className="button quiet" aria-pressed={shown} aria-label={`Favourite ${name}`} disabled={busy} onClick={toggle}><Icon name="heart" />{shown ? "A favourite" : "Favourite"}</button>
      <p role="alert" className="error">{error}</p>
    </div>
  );
}
