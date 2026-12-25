"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { deleteReply, loadReplies, reportReply, sendReply } from "@/app/reply-actions";
import type { ReviewReply } from "@/lib/reviews";
import { Avatar } from "./avatar";
import { Icon } from "./icon";
import { Report } from "./report";
import { Spoiler } from "./spoiler";
import { When } from "./when";

/** Replies under one review. They're fetched when opened, so a page of reviews stays quick. */
export function ReviewReplies({ review, by, count, covered, signedIn, signIn, first }: {
  review: number; by: string; count: number; covered: boolean; signedIn: boolean; signIn: string | null; first?: ReviewReply[];
}) {
  const [open, setOpen] = useState(!!first);
  const [list, setList] = useState<ReviewReply[] | null>(first ?? null);
  const [text, setText] = useState("");
  const [spoiler, setSpoiler] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);
  const jump = useRef(false);
  useEffect(() => { if (open && jump.current) { jump.current = false; box.current?.focus(); } }, [open]);
  const n = list?.filter((r) => !r.held).length ?? count;

  const run = (work: () => Promise<{ error?: string; list?: ReviewReply[] }>, done?: (list: ReviewReply[]) => void) => start(async () => {
    setError(""); setNote("");
    const r = await work().catch(() => ({ error: "That didn't work. Check your connection and try again." }) as { error?: string; list?: ReviewReply[] });
    if (r.error || !r.list) return setError(r.error ?? "That didn't work. Try again.");
    setList(r.list); done?.(r.list);
  });
  const toggle = () => {
    if (open) return setOpen(false);
    jump.current = !count && signedIn;
    setOpen(true);
    if (!list) run(() => loadReplies(review));
  };
  const label = n ? `${n} ${n === 1 ? "reply" : "replies"}` : "Reply";
  return (
    <>
      {!first && <button type="button" className="plain reply-open" aria-expanded={open} aria-label={`${label}, review by ${by}`} onClick={toggle}><Icon name="chat" size={18} />{label}</button>}
      {open && (
        <div className="replies">
          {!list && !error && <p className="hint" role="status">Getting the replies…</p>}
          {list && list.length > 0 && (
            <ul aria-label={`Replies to ${by}`}>
              {list.map((r) => (
                <li key={r.id}>
                  <p className="meta"><Link className="by-line" href={`/user/${r.username}`}><Avatar name={r.username} colour={r.colour} picture={r.picture} /><b>{r.username}</b></Link>{r.staff && <span className="mod">Moderator</span>}<When at={r.created_at} /></p>
                  {(r.spoiler || covered) && !r.mine ? <Spoiler label={`reply by ${r.username}`}>{r.body}</Spoiler> : <p className="review-text">{r.body}</p>}
                  {r.held && <p className="hint">Waiting for a moderator. Only you can see it.</p>}
                  {r.mine ? <button type="button" className="plain" disabled={busy} aria-label={`Delete your reply: ${r.body.slice(0, 40)}`} onClick={() => { if (confirm("Delete this reply?")) run(() => deleteReply(r.id, review)); }}>Delete</button>
                    : signedIn && <Report what={`${r.username}'s reply`} send={reportReply.bind(null, r.id)} />}
                </li>
              ))}
            </ul>
          )}
          {signIn ? <p><Link className="button quiet small" href={signIn}>Sign in to reply</Link></p> : signedIn && (
            <form onSubmit={(e) => { e.preventDefault(); run(() => sendReply(review, text, spoiler), (l) => { setText(""); setSpoiler(false); setNote(l.findLast((r) => r.mine)?.held ? "Sent. A moderator will check it first." : ""); }); }}>
              <textarea ref={box} aria-label={`Reply to ${by}`} placeholder={`Reply to ${by}`} rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="row"><button className="button small" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send reply"}</button><label className="check"><input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} /> It has a spoiler</label></div>
            </form>
          )}
          <p role="status" className="hint">{note}</p>
          <p role="alert" className="error">{error}</p>
        </div>
      )}
    </>
  );
}
