"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { MediaType } from "@/lib/filters";
import { listHref, SORTS, type ListKind, type ListView } from "@/lib/my-list";
import { Icon } from "./icon";

/** Search, sort and films-or-shows for your own lists. A choice applies straight away; a search waits for Enter or the button. */
export function ListBar({ kind, view }: { kind: ListKind; view: ListView }) {
  const router = useRouter();
  const [going, start] = useTransition();
  const [q, setQ] = useState(view.q), [sort, setSort] = useState(view.sort), [type, setType] = useState(view.type);
  // Back and forward change the address without touching this form.
  const now = listHref(kind, { ...view, page: 1 }), [was, setWas] = useState(now);
  if (was !== now) { setWas(now); setQ(view.q); setSort(view.sort); setType(view.type); }
  const go = (next: Partial<ListView>) => start(() => router.push(listHref(kind, { q: q.trim(), sort, type, ...next }), { scroll: false }));
  return (
    <form action="/seen" className="list-bar" role="search" aria-label="My list" aria-busy={going} onSubmit={(e) => { e.preventDefault(); go({}); }}>
      {kind === "want" && <input type="hidden" name="show" value="want" />}
      <div className="search">
        <Icon name="search" />
        <input type="search" name="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this list" aria-label="Search this list" maxLength={100} autoComplete="off" enterKeyHint="search" />
        <button className="button quiet">Search</button>
      </div>
      <label className="choice"><span>Sort by</span>
        <select name="sort" value={sort} onChange={(e) => { setSort(e.target.value); go({ sort: e.target.value }); }}>{SORTS[kind].map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
      </label>
      <label className="choice"><span>Show</span>
        <select name="type" value={type ?? ""} onChange={(e) => { const to = (e.target.value || undefined) as MediaType | undefined; setType(to); go({ type: to }); }}><option value="">Films and TV</option><option value="movie">Films</option><option value="tv">TV shows</option></select>
      </label>
      {(view.q || view.type) && <Link className="button quiet" href={listHref(kind, { sort })} scroll={false}><Icon name="cross" />Clear</Link>}
    </form>
  );
}
