"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { inviteToList } from "@/app/lists-actions";
import type { ListPerson } from "@/lib/lists";
import { Avatar } from "./avatar";

/** Who else can add to a list, for the person who made it. */
export function ListPeople({ list, people, friends, waiting }: { list: number; people: ListPerson[]; friends: string[]; waiting: boolean }) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const left = friends.filter((f) => !people.some((p) => p.username === f));
  const run = (name: string, on: boolean) => start(async () => setError((await inviteToList(list, name, on).catch(() => ({ error: "That didn't save. Check your connection." }))).error ?? ""));
  return (
    <>
      <p>Invite people to add, move and take off titles with you. Only you can rename the list, share it publicly or delete it.</p>
      {people.length > 0 && (
        <ul className="plain-list" aria-label="People on this list">
          {people.map((p) => (
            <li key={p.username}>
              <Link className="by-line" href={`/user/${p.username}`}><Avatar name={p.username} colour={p.colour} picture={p.picture} /><b>{p.username}</b></Link>
              <span className="row"><span className="soft">{p.joined ? "Can add titles" : "Invited"}</span><button type="button" className="button quiet small" disabled={busy} aria-label={`${p.joined ? "Remove" : "Take back"} ${p.username}`} onClick={() => run(p.username, false)}>{p.joined ? "Remove" : "Take back"}</button></span>
            </li>
          ))}
        </ul>
      )}
      {waiting ? <p className="hint">You can invite people once a moderator has checked the list.</p>
        : people.length >= 10 ? <p className="hint">That&apos;s everyone it can take: 10 people besides you.</p>
        : left.length ? (
          <form className="inline-form invite" onSubmit={(e) => { e.preventDefault(); run(String(new FormData(e.currentTarget).get("friend")), true); }}>
            <label>Someone who follows you back<select name="friend" key={left.join()}>{left.map((f) => <option key={f}>{f}</option>)}</select></label>
            <button className="button" disabled={busy}>Invite</button>
          </form>
        ) : <p className="hint">{friends.length ? "You've invited everyone who follows you back." : "You can invite people once you follow each other."}</p>}
      <p role="alert" className="error">{error}</p>
    </>
  );
}
