"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { callOffNight, joinNight, planNight } from "@/app/night-actions";
import type { Spot } from "@/app/room-actions";
import type { Night } from "@/lib/nights";
import { placeName } from "@/lib/place";
import { ActButton } from "./act-button";
import { Icon } from "./icon";
import { When } from "./when";

const LONGEST = 2 ** 31 - 1;

/** One room night. `named` also says which film or episode it's for. */
export function NightRow({ night: n, signedIn, staff, named, on, here }: { night: Night; signedIn: boolean; staff: boolean; named?: boolean; on: boolean; here?: boolean }) {
  const router = useRouter();
  // When it starts, the page finds out that the room is open.
  useEffect(() => {
    const left = Date.parse(n.starts_at) - Date.now();
    if (left <= 0 || left > LONGEST) return;
    const timer = setTimeout(() => router.refresh(), left + 1500);
    return () => clearTimeout(timer);
  }, [n.starts_at, router]);
  const back = n.season_number === null ? `/movie/${n.tmdb_id}` : `/tv/${n.tmdb_id}?season=${n.season_number}`;
  const missing = n.needed - n.going, open = n.state === "open";
  return (
    <li className="night" data-on={on}>
      <Icon name="calendar" size={24} />
      <div>
        {named ? <p><b><Link href={back}>{placeName(n)}</Link></b></p> : null}
        <p className={named ? undefined : "night-when"}>{on ? <span className="live">On now, since <When at={n.starts_at} only="time" /></span> : <When at={n.starts_at} weekday />}</p>
        <p className="hint">{n.going} {n.going === 1 ? "person is" : "people are"} coming.{!open && missing > 0 && ` The room opens if ${missing} more say${missing === 1 ? "s" : ""} yes.`}</p>
      </div>
      <span className="row">
        {on && open && !here ? <Link className="button small" href={`/room/${n.room_id}`}>Go to the room</Link>
          : !signedIn ? <Link className="button quiet small" href={`/signin?next=${encodeURIComponent(back)}`}>Sign in to join</Link>
          : (!on || !open) && <ActButton className={n.coming ? "button quiet small" : "button small"} label={`${n.coming ? "✓ Coming" : "I'm coming"}: ${placeName(n)}`} act={() => joinNight(n.id, !n.coming)}>{n.coming ? "✓ Coming" : "I'm coming"}</ActButton>}
        {!on && (n.planner || staff) && <ActButton className="plain" label={`Call it off: ${placeName(n)}`} sure="Call it off? Everyone who's coming will be told." act={() => callOffNight(n.id)}>Call it off</ActButton>}
      </span>
    </li>
  );
}

const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
/** Eight in the evening: today if that's still far enough away, or else tomorrow. */
function evening() {
  const d = new Date();
  if (d.getHours() >= 19) d.setDate(d.getDate() + 1);
  d.setHours(20, 0, 0, 0);
  return d;
}

export function PlanNight({ spot, about }: { spot: Spot; about?: string }) {
  const [form, setForm] = useState<{ first: string; min: string; max: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const input = useRef<HTMLInputElement>(null), opener = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (form) input.current?.focus(); }, [form]);
  const close = () => { setForm(null); setError(""); setTimeout(() => opener.current?.focus()); };
  if (!form) return (
    <button ref={opener} type="button" className="button quiet" aria-label={about && `Plan a room night for ${about}`} onClick={() => setForm({ first: local(evening()), min: local(new Date(Date.now() + 1_800_000)), max: local(new Date(Date.now() + 30 * 86_400_000)) })}><Icon name="calendar" />Plan a room night</button>
  );
  return (
    <form className="plan-night" onKeyDown={(e) => { if (e.key === "Escape") close(); }} onSubmit={(e) => {
      e.preventDefault();
      const at = new Date(String(new FormData(e.currentTarget).get("at")));
      start(async () => {
        const r = Number.isNaN(at.getTime()) ? { error: "Pick a day and a time." } : await planNight(spot, at.toISOString()).catch(() => ({ error: "That didn't save. Check your connection and try again." }));
        if (r.error) setError(r.error); else close();
      });
    }}>
      <label>When shall we talk about it?<input ref={input} type="datetime-local" name="at" required min={form.min} max={form.max} defaultValue={form.first} /></label>
      <p className="hint">Your own time. Everyone else sees it in theirs. The bell reminds people an hour before.</p>
      <span className="row"><button className="button small" disabled={busy}>{busy ? "Saving…" : "Plan it"}</button><button type="button" className="plain" onClick={close}>Cancel</button></span>
      <p role="alert" className="error">{error}</p>
    </form>
  );
}
