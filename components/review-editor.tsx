"use client";
import { useRef, useState, useTransition } from "react";
import { deleteReview, saveReview } from "@/app/review-actions";
import type { MediaType } from "@/lib/filters";
import type { MyReview } from "@/lib/reviews";
import { ReviewText } from "./review-text";
import { When } from "./when";

export function ReviewEditor({ type, id, season, name, existing }: { type: MediaType; id: number; season: number | null; name: string; existing: MyReview | null }) {
  const current = existing && !existing.deleted ? existing : null;
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(existing?.body ?? "");
  const [spoiler, setSpoiler] = useState(existing?.spoiler ?? false);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);

  if (existing?.status === "removed") return <p className="notice">A moderator removed your review of {name}. You can&apos;t post another one here.</p>;

  if (current && !editing) return (
    <div className="notice">
      <h3>Your review</h3>
      <p className="meta"><span>Posted <When at={current.created_at} /></span>{current.edited_at && <span>Edited <When at={current.edited_at} /></span>}</p>
      {current.status === "held" && <p role="status"><b>Waiting for a moderator.</b> Only you can see it for now. Links, contact details and some words are checked first.</p>}
      <ReviewText body={current.body} spoiler={false} by="you" />
      <p role="alert" className="error">{error}</p>
      <div className="row">
        <button type="button" className="button quiet" disabled={busy} onClick={() => { setBody(current.body); setSpoiler(current.spoiler); setEditing(true); }}>Edit</button>
        <button type="button" className="plain" disabled={busy} onClick={() => {
          if (!confirm("Delete your review? You can write a new one later.")) return;
          start(async () => { const r = await deleteReview(current.id).catch(() => ({ error: "That didn't work. Try again." })); setError(r.error ?? ""); });
        }}>Delete</button>
      </div>
    </div>
  );

  const hideSelection = () => {
    const el = box.current!;
    const [from, to] = [el.selectionStart, el.selectionEnd];
    if (from === to) return setError("Select the words you want to hide first.");
    setError("");
    setBody(`${body.slice(0, from)}>!${body.slice(from, to)}!<${body.slice(to)}`);
    el.focus();
  };

  return (
    <form className="notice editor" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await saveReview({ type, id, season, body, spoiler }).catch(() => ({ error: "That didn't save. Check your connection and try again." }));
        setError(r.error ?? "");
        if (!r.error) setEditing(false);
      });
    }}>
      <label><b>{current ? "Edit your review" : `Review ${name}`}</b>
        <textarea ref={box} value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={4000} required placeholder="What did you think?" />
      </label>
      <div className="row">
        <button type="button" className="button quiet" onClick={hideSelection}>Hide selected text</button>
        <label className="check"><input type="checkbox" checked={spoiler || !!current?.spoiler_locked} disabled={current?.spoiler_locked} onChange={(e) => setSpoiler(e.target.checked)} /> The whole review is a spoiler</label>
      </div>
      <p className="hint">Hidden text is blurred until someone taps it.{current?.spoiler_locked ? " A moderator marked this one as a spoiler." : ""}</p>
      <p role="alert" className="error">{error}</p>
      <div className="row">
        <button className="button" disabled={busy}>{busy ? "Posting…" : current ? "Save" : "Post review"}</button>
        {current && <button type="button" className="plain" onClick={() => { setEditing(false); setError(""); }}>Cancel</button>}
      </div>
    </form>
  );
}
