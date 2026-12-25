"use client";
import Image from "next/image";
import { useEffect, useState, useTransition } from "react";
import { moveOnList, putOnList } from "@/app/lists-actions";
import type { Suggestion } from "@/app/search/suggest/route";
import type { MediaType } from "@/lib/filters";
import type { ListItem } from "@/lib/lists";
import { Icon } from "./icon";
import { Poster } from "./poster";

const FAILED = { error: "That didn't save. Check your connection." };

/** Search for a title and add it, without leaving the list. */
function Finder({ list, has, run, busy }: { list: number; has: Set<string>; run: (work: () => Promise<{ error?: string }>) => void; busy: boolean }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Suggestion[] | null>(null);
  const typed = text.trim();
  useEffect(() => {
    if (typed.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/search/suggest?q=${encodeURIComponent(typed)}`, { signal: stop.signal });
        if (res.ok) setFound(((await res.json()) as Suggestion[]).filter((s) => !s.person));
      } catch { /* typing on, or offline */ }
    }, 180);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [typed]);
  const items = typed.length < 2 ? null : found;
  return (
    <div className="finder">
      <label>Add a film or show<input type="search" value={text} maxLength={100} autoComplete="off" placeholder="Start typing a title" onChange={(e) => setText(e.target.value)} /></label>
      <p role="status" className={items?.length ? "sr" : undefined}>{items && (items.length ? `${items.length} found` : "No titles match that.")}</p>
      {items && items.length > 0 && (
        <ul className="plain-list" aria-label="Found">
          {items.map((s) => {
            const [, type, id] = s.href.split("/") as [string, MediaType, string], on = has.has(`${type}:${id}`);
            return (
              <li key={s.href}>
                <span className="found">{s.picture ? <Image src={`https://image.tmdb.org/t/p/w92${s.picture}`} alt="" width={40} height={60} unoptimized /> : <span className="blank" aria-hidden="true">{s.name[0]}</span>}<span><b>{s.name}</b><span className="hint">{s.detail}</span></span></span>
                <button type="button" className="button quiet small" disabled={busy || on} aria-label={on ? `Added ${s.name}` : `Add ${s.name}`} onClick={() => run(() => putOnList(list, type, Number(id), true))}>{on ? <><Icon name="check" size={17} />Added</> : "Add"}</button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ListRows({ list, items }: { list: number; items: ListItem[] }) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const run = (work: () => Promise<{ error?: string }>) => start(async () => setError((await work().catch(() => FAILED)).error ?? ""));
  return (
    <>
      <Finder list={list} has={new Set(items.map((i) => `${i.type}:${i.id}`))} run={run} busy={busy} />
      <p role="alert" className="error">{error}</p>
      <ol className="list-rows" aria-label="On this list">
        {items.map((i, n) => (
          <li key={`${i.type}:${i.id}`}>
            <span className="found"><Poster path={i.poster} name={i.name} size={342} /><span><b>{i.name}</b><span className="hint">{i.year ?? "No date"}{i.by && `, added by ${i.by}`}</span></span></span>
            <span className="moves">
              <button type="button" className="plain" disabled={busy || n === 0} aria-label={`Move ${i.name} up`} title="Up" onClick={() => run(() => moveOnList(list, i.type, i.id, "up"))}><span className="turn"><Icon name="left" size={18} /></span></button>
              <button type="button" className="plain" disabled={busy || n === items.length - 1} aria-label={`Move ${i.name} down`} title="Down" onClick={() => run(() => moveOnList(list, i.type, i.id, "down"))}><span className="turn"><Icon name="right" size={18} /></span></button>
              <button type="button" className="plain" disabled={busy} aria-label={`Take ${i.name} off the list`} title="Take off" onClick={() => run(() => putOnList(list, i.type, i.id, false))}><Icon name="cross" size={18} /></button>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
