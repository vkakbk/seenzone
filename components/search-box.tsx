"use client";
import Form from "next/form";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { Suggestion } from "@/app/search/suggest/route";
import { Icon } from "./icon";

/** Suggests titles and people as you type. Enter still searches for exactly what you typed. */
export function SearchBox({ value = "", id = "q" }: { value?: string; id?: string }) {
  const router = useRouter();
  const list = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  const [found, setFound] = useState<{ for: string; items: Suggestion[] }>({ for: "", items: [] });
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  // The search page shows what was searched for.
  const [last, setLast] = useState(value);
  if (last !== value) { setLast(value); setText(value); setOpen(false); setAt(-1); }

  const typed = text.trim();
  useEffect(() => {
    if (!open || typed.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/search/suggest?q=${encodeURIComponent(typed)}`, { signal: stop.signal });
        if (res.ok) { setFound({ for: typed, items: await res.json() }); setAt(-1); }
      } catch { /* typing on, or offline: Enter still works */ }
    }, 180);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [typed, open]);

  const items = typed.length < 2 ? [] : found.items;
  const showing = open && items.length > 0;
  const go = (to: string) => { setOpen(false); setText(value); input.current?.blur(); router.push(to); };

  return (
    <Form action="/search" className="search" role="search" aria-label={id === "q" ? "Quick search" : "Search"} onSubmit={() => setOpen(false)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <label htmlFor={id} className="sr">Film, show or person</label>
      <Icon name="search" />
      <input ref={input} id={id} name="q" type="search" required maxLength={100} value={text} placeholder="Films, shows and people" autoComplete="off" enterKeyHint="search"
        role="combobox" aria-expanded={showing} aria-controls={list} aria-autocomplete="list" aria-activedescendant={showing && at >= 0 ? `${list}-${at}` : undefined}
        onChange={(e) => { setText(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && showing) { e.preventDefault(); setOpen(false); }
          if (!showing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((n) => (n + (e.key === "ArrowDown" ? 2 : items.length + 1)) % (items.length + 1) - 1); }
          if (e.key === "Enter" && at >= 0) { e.preventDefault(); go(items[at].href); }
        }} />
      <button className="button">Search</button>
      <ul id={list} role="listbox" aria-label="Suggestions" className="suggestions" hidden={!showing}>
        {showing && items.map((s, i) => (
          // Pressing the mouse would take focus from the box and close the list before the click lands.
          <li key={s.href} id={`${list}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onMouseMove={() => setAt(i)} onClick={() => go(s.href)}>
            {s.picture ? <Image src={`https://image.tmdb.org/t/p/${s.person ? "w45" : "w92"}${s.picture}`} alt="" width={40} height={s.person ? 40 : 60} data-person={s.person} unoptimized />
              : <span className="blank" data-person={s.person} aria-hidden="true">{s.name[0]}</span>}
            <span><b>{s.name}</b><span>{s.detail}</span></span>
          </li>
        ))}
      </ul>
      <span role="status" className="sr">{showing && found.for === typed ? `${items.length} suggestions` : ""}</span>
    </Form>
  );
}
