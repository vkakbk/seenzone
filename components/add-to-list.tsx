"use client";
import { useRef, useState, useTransition } from "react";
import { putOnList, saveList } from "@/app/lists-actions";
import type { MediaType } from "@/lib/filters";
import type { Tick } from "@/lib/lists";
import { Icon } from "./icon";

export function AddToList({ type, id, name, lists }: { type: MediaType; id: number; name: string; lists: Tick[] }) {
  const box = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const run = (work: () => Promise<{ error?: string }>) => start(async () => setError((await work().catch(() => ({ error: "That didn't save. Check your connection." }))).error ?? ""));
  return (
    <>
      <button type="button" className="button quiet" onClick={() => box.current?.showModal()}><Icon name="rows" />Add to a list</button>
      <dialog ref={box} className="sheet" aria-labelledby="add-to-list" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div>
          <div className="head"><h2 id="add-to-list" className="small">Add to a list</h2><button type="button" className="plain" aria-label="Close" onClick={() => box.current?.close()}><Icon name="cross" /></button></div>
          {lists.length > 0 && <fieldset className="bare pick"><legend className="sr">Your lists</legend>{lists.map((l) => (
            <label key={l.id} className="check"><input type="checkbox" checked={l.has} disabled={busy} onChange={() => run(() => putOnList(l.id, type, id, !l.has))} /> {l.name}</label>
          ))}</fieldset>}
          <form className="editor" onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget, called = String(new FormData(form).get("name"));
            run(async () => {
              const r = await saveList({ id: null, name: called, about: "", public: false });
              if (!r.id) return r;
              form.reset();
              return putOnList(r.id, type, id, true);
            });
          }}>
            <label>New list<input name="name" maxLength={80} required placeholder="Best heist films" /></label>
            <button className="button" disabled={busy}>Make it and add {name}</button>
            <p className="hint">New lists are private. You can share one from its page.</p>
          </form>
          <p role="alert" className="error">{error}</p>
        </div>
      </dialog>
    </>
  );
}
