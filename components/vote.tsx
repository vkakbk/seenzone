"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { voteReview } from "@/app/review-actions";

export function Vote({ id, by, score, frozen, mine, initial, signIn }: {
  id: number; by: string; score: number | null; frozen: boolean; mine: boolean; initial: number; signIn: string | null;
}) {
  const [now, setNow] = useState({ vote: initial, score, frozen });
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();

  const cast = (value: 1 | -1) => start(async () => {
    const next = now.vote === value ? 0 : value;
    const result = await voteReview(id, next).catch(() => ({ error: "That didn't save. Check your connection." }));
    if (result.error !== undefined) return setNote(result.error);
    setNow({ vote: next, score: result.score, frozen: result.frozen });
    setNote(next && !result.counts ? "Saved. Your votes start counting once your account is a day old." : "");
  });
  const arrow = (value: 1 | -1, sign: string, label: string) =>
    signIn && !mine ? <Link href={signIn} className="vote" aria-label={`Sign in to ${label.toLowerCase()}`}>{sign}</Link>
    : <button type="button" className="vote" aria-pressed={now.vote === value} aria-label={`${label} ${by}'s review`} disabled={busy || mine} onClick={() => cast(value)}>{sign}</button>;

  return (
    <div className="votes">
      {arrow(1, "▲", "Upvote")}
      {now.frozen ? <span className="score" title="Votes came in unusually fast, so we're checking them">Checking votes</span> : <b className="score">{now.score}</b>}
      {arrow(-1, "▼", "Downvote")}
      <span role="status" className="hint">{note}</span>
    </div>
  );
}
