"use client";
import { localToday } from "@/lib/dates";
import Link from "next/link";
import { useState, useTransition } from "react";
import { setSeen } from "@/app/actions";
import { stopShow } from "@/app/bell-actions";
import type { NextUp } from "@/lib/up-next";
import { Icon } from "./icon";
import { Poster } from "./poster";

/** One show and the episode you'd watch next. Marking it brings up the one after. */
export function NextCard({ next: n, canStop }: { next: NextUp; canStop?: boolean }) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const run = (work: () => Promise<{ error?: string }>) => start(async () => setError((await work().catch(() => ({ error: "That didn't save. Check your connection." }))).error ?? ""));
  const spot = `season ${n.season}, episode ${n.episode}`;
  return (
    <div className="next-card">
      <Link href={`/tv/${n.id}?season=${n.season}`}>
        <Poster path={n.poster} name={n.show} size={342} />
        <span><b>{n.show}</b><span className="live-ish">Season {n.season}, episode {n.episode}</span><span className="line-text">{n.name}</span></span>
      </Link>
      <div className="next-do">
        <button type="button" className="button small" disabled={busy} aria-label={`Seen it: ${n.show}, ${spot}`} onClick={() => run(() => setSeen({ type: "tv", id: n.id, season: n.season, episodes: [n.episode], seen: true, day: localToday() }))}><Icon name="check" size={18} />Seen it</button>
        {canStop && <button type="button" className="plain" disabled={busy} aria-label={`Stop watching ${n.show}`} onClick={() => run(() => stopShow(n.id, true))}>Stop watching</button>}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}

export function WatchAgain({ id, name }: { id: number; name: string }) {
  const [busy, start] = useTransition();
  return <button type="button" className="plain" disabled={busy} aria-label={`Bring back ${name}`} onClick={() => start(async () => { await stopShow(id, false).catch(() => {}); })}>Bring back</button>;
}
