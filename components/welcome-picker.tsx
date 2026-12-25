"use client";
import { useEffect, useState, useTransition } from "react";
import type { Suggestion } from "@/app/search/suggest/route";
import { saveLoved } from "@/app/list-actions";
import { Icon } from "./icon";
import { Poster } from "./poster";

export type Choice = { id: number; name: string; poster: string | null; year: number | null };
const MOST = 6;

export function WelcomePicker({ films }: { films: Choice[] }) {
  const [picked, setPicked] = useState<Choice[]>([]);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ for: string; films: Choice[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const typed = text.trim();

  useEffect(() => {
    if (typed.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/search/suggest?q=${encodeURIComponent(typed)}`, { signal: stop.signal });
        if (res.ok) setFound({ for: typed, films: ((await res.json()) as Suggestion[]).filter((s) => s.href.startsWith("/movie/")).map((s) => ({ id: Number(s.href.slice(7)), name: s.name, poster: s.picture, year: Number(/\d{4}$/.exec(s.detail)?.[0]) || null })) });
      } catch { /* typing on, or offline */ }
    }, 250);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [typed]);

  const results = typed.length < 2 ? null : found;
  // What they found by searching stays in view once the box is cleared.
  const extra = picked.filter((p) => !films.some((f) => f.id === p.id));
  const shown = results ? results.films : [...extra, ...films];
  const toggle = (f: Choice) => { setError(""); setPicked((old) => (old.some((p) => p.id === f.id) ? old.filter((p) => p.id !== f.id) : old.length < MOST ? [...old, f] : old)); };
  return (
    <>
      <div className="inline-form welcome-search"><label>Not here? Search for it<input type="search" value={text} onChange={(e) => setText(e.target.value)} maxLength={100} autoComplete="off" placeholder="Film name" /></label></div>
      <p role="status" className={results && !results.films.length ? undefined : "sr"}>{results ? (results.films.length ? `${results.films.length} found` : `No films called ${results.for}.`) : ""}</p>
      <ul className="grid welcome-grid">
        {shown.map((f) => {
          const on = picked.some((p) => p.id === f.id);
          return (
            <li key={f.id}>
              <button type="button" className="card" aria-pressed={on} disabled={!on && picked.length === MOST} onClick={() => toggle(f)}>
                <span className="frame"><Poster path={f.poster} name={f.name} size={342} />{on && <span className="stub" data-film="true"><Icon name="heart" size={17} /></span>}</span>
                <span className="name">{f.name}</span><span className="meta">{f.year}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="welcome-bar">
        <p role="status"><b>{picked.length} of {MOST} picked</b></p>
        <p role="alert" className="error">{error}</p>
        <button type="button" className="button" disabled={busy || !picked.length} onClick={() => start(async () => { const r = await saveLoved(picked.map((p) => p.id)).catch((e) => { if (String(e?.digest ?? "").startsWith("NEXT_")) throw e; return { error: "That didn't save. Check your connection." }; }); setError(r?.error ?? ""); })}>{busy ? "Finding films…" : "See suggestions"}</button>
      </div>
    </>
  );
}
