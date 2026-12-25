"use client";
import { useRef, useState } from "react";
import type { Message } from "@/lib/rooms";
import { Icon } from "./icon";

const DAY = 86_400_000;
const isOver = (m: Message, now = Date.now()) => now > Date.parse(m.created_at) + DAY;

/** The choices under a poll's question. How it's going shows once you've voted, or if you can't. */
export function Poll({ m, seen, stopped, vote }: { m: Message; seen: boolean; stopped: boolean; vote: (choice: number) => void }) {
  const votes = m.votes ?? m.poll!.map(() => 0);
  const total = votes.reduce((a, b) => a + b, 0);
  const over = isOver(m);
  const can = seen && !stopped && !over && !m.held;
  const results = !!m.my_vote || !can;
  return (
    <div className="poll">
      <ul>
        {m.poll!.map((words, i) => {
          const share = total ? Math.round((100 * votes[i]) / total) : 0;
          const mine = m.my_vote === i + 1;
          const inside = <><span>{words}{mine && <> <Icon name="check" size={16} /><span className="sr">Your vote</span></>}</span>{results && <b>{share}%<span className="sr">, {votes[i]} {votes[i] === 1 ? "vote" : "votes"}</span></b>}</>;
          const style = results ? { backgroundSize: `${share}% 100%` } : undefined;
          return <li key={i}>{can ? <button type="button" aria-pressed={mine} style={style} onClick={() => vote(i + 1)}>{inside}</button> : <span className="choice" data-mine={mine} style={style}>{inside}</span>}</li>;
        })}
      </ul>
      <p className="poll-foot">{[results && `${total} ${total === 1 ? "vote" : "votes"}`, over ? "This poll has closed" : !seen ? "Only people who've seen it can vote" : m.my_vote ? "Press another to change yours" : "Vote to see how it's going"].filter(Boolean).join(". ")}.</p>
    </div>
  );
}

export function PollForm({ busy, post, cancel }: { busy: boolean; post: (question: string, choices: string[]) => void; cancel: () => void }) {
  const [question, setQuestion] = useState("");
  const [choices, setChoices] = useState(["", ""]);
  const last = useRef<HTMLInputElement>(null);
  const filled = choices.map((c) => c.trim()).filter(Boolean);
  const twice = new Set(filled.map((c) => c.toLowerCase())).size < filled.length;
  return (
    <form className="poll-form" onSubmit={(e) => { e.preventDefault(); post(question.trim(), filled); }}>
      <label>Ask the room<input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={200} autoFocus autoComplete="off" placeholder="Was the ending earned?" /></label>
      {choices.map((c, i) => <label key={i}>Choice {i + 1}<input ref={i === choices.length - 1 ? last : undefined} value={c} onChange={(e) => setChoices(choices.map((o, k) => (k === i ? e.target.value : o)))} maxLength={80} autoComplete="off" /></label>)}
      {twice && <p className="error">Two of those are the same.</p>}
      <div className="row">
        <button className="button" disabled={busy || !question.trim() || filled.length < 2 || twice}>Post poll</button>
        {choices.length < 4 && <button type="button" className="button quiet" onClick={() => { setChoices([...choices, ""]); setTimeout(() => last.current?.focus()); }}>Add a choice</button>}
        <button type="button" className="button quiet" onClick={cancel}>Cancel</button>
      </div>
      <p className="hint">Open for a day, to people who&apos;ve seen it. Votes are counted without names.</p>
    </form>
  );
}
