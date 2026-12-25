"use client";

import { type ReactNode, type ToggleEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import type { Department, Person } from "@/lib/credits";
import { Rows } from "./people";

type All = { cast: Person[]; crew: Department[] };

/** The full lists, fetched the first time either is opened. */
export function Everyone({ type, id, cast, crew }: { type: string; id: number; cast: number; crew: number }) {
  const [all, setAll] = useState<All | "asking" | "failed" | null>(null);
  const ask = async () => {
    if (all && all !== "failed") return;
    setAll("asking");
    const r = await fetch(`/credits?type=${type}&id=${id}`).catch(() => null);
    setAll(r?.ok ? await r.json().catch(() => "failed") : "failed");
  };
  // Someone on a slow phone may open a list before the page has finished starting.
  const box = useRef<HTMLDivElement>(null);
  const openedEarly = useEffectEvent(() => { if (box.current?.querySelector("details[open]")) ask(); });
  useEffect(() => openedEarly(), []);
  const list = (show: (all: All) => ReactNode) =>
    all === "failed" ? <p role="alert">That didn&apos;t load. <button className="plain" onClick={ask}>Try again</button></p>
      : all === null || all === "asking" ? <p role="status" className="soft">Loading everyone…</p> : show(all);
  const onToggle = (e: ToggleEvent<HTMLDetailsElement>) => { if (e.newState === "open") ask(); };
  return (
    <div ref={box}>
      {cast > 0 && <details className="everyone" onToggle={onToggle}><summary>Full cast <span>{cast}</span></summary>{list((a) => <Rows people={a.cast} />)}</details>}
      {crew > 0 && <details className="everyone" onToggle={onToggle}><summary>Full crew <span>{crew}</span></summary>{list((a) => a.crew.map((d) => <section key={d.name}><h3>{d.name}</h3><Rows people={d.people} /></section>))}</details>}
    </div>
  );
}
