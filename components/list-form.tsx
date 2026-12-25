"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteList, saveList } from "@/app/lists-actions";

export function ListForm({ list, shared }: { list?: { id: number; name: string; about: string; public: boolean }; shared?: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState<{ error?: string; done?: string }>({});
  const [busy, start] = useTransition();
  return (
    <form className="editor list-form" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      start(async () => {
        const r = await saveList({ id: list?.id ?? null, name: String(f.get("name")), about: String(f.get("about")), public: f.get("public") === "on" }).catch(() => ({ error: "That didn't save. Check your connection.", id: undefined }));
        if (!list && r.id) router.push(`/list/${r.id}?edit=1`);
        else setNote(r.error ? { error: r.error } : { done: "Saved." });
      });
    }}>
      <label>Name<input name="name" defaultValue={list?.name} maxLength={80} required placeholder="Best heist films" /></label>
      <label>What&apos;s it about? (optional)<textarea name="about" rows={2} maxLength={500} defaultValue={list?.about} /></label>
      <label className="check"><input type="checkbox" name="public" defaultChecked={list?.public} /> Public: show it on my profile</label>
      <p className="hint">{shared ? "Leave this off and only the people on it can see it." : "Leave this off and only you can see it."}{!list && " You can invite friends to add to it once it's made."}</p>
      <p role="alert" className="error">{note.error}</p>
      <p role="status" className="done">{note.done}</p>
      <div className="row"><button className="button" disabled={busy}>{list ? "Save" : "Make list"}</button></div>
    </form>
  );
}

export function DeleteList({ id, name }: { id: number; name: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  return (
    <>
      <button type="button" className="plain" disabled={busy} onClick={() => {
        if (!confirm(`Delete "${name}"? This can't be undone.`)) return;
        start(async () => {
          const r = await deleteList(id).catch(() => ({ error: "That didn't work. Try again." }));
          if (r.error) setError(r.error); else router.push("/seen?show=lists");
        });
      }}>Delete this list</button>
      <span role="alert" className="error">{error}</span>
    </>
  );
}
