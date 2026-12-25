"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { blockAuthor, chatAccess, modMessage, postMessage, reportMessage } from "@/app/room-actions";
import type { Message, RoomInfo } from "@/lib/rooms";
import { localDay, useHere, When } from "./when";

const PAGE = 50;
const REASONS = [["spoiler", "Spoiler for something else"], ["abuse", "Abuse or hate"], ["spam", "Spam"], ["other", "Something else"]] as const;
const OOPS = "That didn't work. Check your connection and try again.";

const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

/** Puts a fresh page from the server over what we have, so gaps fill in and removed messages go. */
function merge(old: Message[], fresh: Message[], older = false): Message[] {
  if (older) return [...fresh, ...old.filter((m) => !fresh.some((f) => f.id === m.id))];
  const first = fresh.length === PAGE ? fresh[0].id : 0;
  const last = fresh.at(-1)?.id ?? 0;
  if (old.length && first > old[old.length - 1].id) return fresh; // away so long that there's a gap
  return [...old.filter((m) => m.id < first), ...fresh, ...old.filter((m) => m.id > last)];
}

/** One signed-in connection. Its pass is renewed shortly before it runs out. */
async function connect(): Promise<SupabaseClient | null> {
  let access = await chatAccess();
  if (!access) return null;
  const expires = (token: string) => JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000;
  let renewing: Promise<unknown> | null = null;
  return createClient(access.url, access.key, {
    accessToken: async () => {
      if (expires(access!.token) < Date.now() + 60_000) {
        renewing ??= chatAccess().then((a) => { access = a ?? access; }).finally(() => { renewing = null; });
        await renewing.catch(() => {});
      }
      return access!.token;
    },
  });
}

export function Chat({ info: first, initial, me, staff }: { info: RoomInfo; initial: Message[]; me: { username: string; staff: boolean }; staff: boolean }) {
  const room = first.id;
  const router = useRouter();
  const here = useHere();
  const [info, setInfo] = useState(first);
  const [list, setList] = useState<Message[]>(() => initial.toReversed());
  const [more, setMore] = useState(initial.length === PAGE);
  const [live, setLive] = useState<"starting" | "yes" | "no">("starting");
  const [unread, setUnread] = useState(0);
  const [menu, setMenu] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const db = useRef<SupabaseClient | null>(null);
  const log = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const keep = useRef<number | null>(null); // distance from the bottom to hold while older messages load
  const hidden = useRef(new Set(first.blocked));
  const lastSent = useRef(0);
  const gone = useRef(new Set<number>());

  const add = useCallback((m: Message) => {
    if (hidden.current.has(m.username) || gone.current.has(m.id)) return;
    setList((old) => (old.some((o) => o.id === m.id && !o.held) ? old : [...old.filter((o) => o.id !== m.id), m].sort((a, b) => a.id - b.id)));
    if (!atEnd.current && m.username !== me.username) setUnread((n) => n + 1);
  }, [me.username]);

  const catchUp = useCallback(async () => {
    const client = db.current;
    if (!client) return;
    const [{ data: rooms }, { data: page }] = await Promise.all([client.rpc("room_info", { p_room: room }), client.rpc("list_messages", { p_room: room, p_before: null })]);
    const now = (rooms as RoomInfo[] | null)?.[0];
    if (now) {
      if (!now.can_read) return router.refresh();
      hidden.current = new Set(now.blocked);
      setInfo(now);
    }
    if (page) setList((old) => merge(old, (page as Message[]).toReversed().filter((m) => !gone.current.has(m.id))));
  }, [room, router]);

  useEffect(() => {
    if (document.querySelector(".badge")) router.refresh(); // they've come in, so the number at the top can go
    let ended = false;
    let retry: ReturnType<typeof setTimeout>;
    const start = async () => {
      const client = await connect().catch(() => null);
      if (ended) return;
      if (!client) { setLive("no"); retry = setTimeout(start, 5000); return; }
      db.current = client;
      client.channel(`room:${room}`, { config: { private: true } })
        .on("broadcast", { event: "message" }, ({ payload }) => add(payload as Message))
        .on("broadcast", { event: "remove" }, ({ payload }) => { gone.current.add(payload.id); setList((old) => old.filter((m) => m.id !== payload.id)); })
        .on("broadcast", { event: "room" }, () => void catchUp())
        .subscribe((status) => {
          if (ended) return;
          setLive(status === "SUBSCRIBED" ? "yes" : "no");
          if (status === "SUBSCRIBED") void catchUp(); // anything said while we were away
        });
    };
    void start();
    // A safety net, in case a live message goes missing.
    const again = () => { if (document.visibilityState === "visible") void catchUp(); };
    const timer = setInterval(again, 30_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      ended = true;
      clearTimeout(retry); clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      void db.current?.removeAllChannels();
      db.current = null;
    };
  }, [add, catchUp, room, router]);

  useLayoutEffect(() => {
    document.body.classList.add("in-room");
    return () => document.body.classList.remove("in-room"); // also runs when this page is kept but hidden
  }, []);

  useLayoutEffect(() => {
    const el = log.current!;
    if (keep.current !== null) { el.scrollTop = el.scrollHeight - keep.current; keep.current = null; }
    else if (atEnd.current) el.scrollTop = el.scrollHeight;
  }, [list, here]);

  const toEnd = () => { const el = log.current!; atEnd.current = true; el.scrollTop = el.scrollHeight; setUnread(0); };

  const older = async () => {
    // Pressed before the chat has finished connecting: give it a moment.
    for (let i = 0; !db.current && i < 50; i++) await new Promise((done) => setTimeout(done, 100));
    const client = db.current;
    if (!client) return setError(OOPS);
    setError("");
    const { data, error: failed } = await client.rpc("list_messages", { p_room: room, p_before: list[0]?.id ?? null });
    if (failed) return setError(OOPS);
    const page = (data as Message[]).toReversed();
    const el = log.current!;
    keep.current = el.scrollHeight - el.scrollTop;
    setMore(page.length === PAGE);
    setList((old) => merge(old, page, true));
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true); setError(""); setNote("");
    // The normal two-second gap is waited out quietly. Longer slow modes explain themselves.
    const gap = info.slow_seconds <= 2 ? lastSent.current + info.slow_seconds * 1000 + 50 - Date.now() : 0;
    if (gap > 0) await new Promise((done) => setTimeout(done, gap));
    const r = await postMessage(room, body).catch(() => ({ error: "That didn't send. Check your connection and try again." }) as Awaited<ReturnType<typeof postMessage>>);
    setSending(false);
    if (r.error) return setError(r.error); // what they typed stays put
    lastSent.current = Date.now();
    setText("");
    atEnd.current = true;
    add({ id: r.id!, username: me.username, staff: me.staff, body, held: r.held, mine: true, created_at: r.created_at! });
  };

  const run = async (act: Promise<{ error?: string }>, done: string, then?: () => void) => {
    const r = await act.catch(() => ({ error: OOPS }));
    setError(r.error ?? "");
    if (r.error) return;
    setMenu(null); setNote(done); then?.();
  };

  const why = info.muted_until ? <>A moderator has muted you until <When at={info.muted_until} />. You can still read.</>
    : info.state === "locked" ? "A moderator has locked this room. You can read it but not post."
    : info.state === "quiet" ? "This room went quiet, so it's read-only. Ask for it again on the title's page to reopen it."
    : null;

  return (
    <div className="chat">
      <div className="log-frame">
        <ol ref={log} className="log" role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          if (atEnd.current && unread) setUnread(0);
        }}>
          {more && <li className="centre"><button type="button" className="button quiet" onClick={older}>Earlier messages</button></li>}
          {!list.length && <li className="centre">Nobody has said anything yet. Go first.</li>}
          {list.map((m, i) => {
            const before = list[i - 1];
            const mine = m.username === me.username;
            const newDay = here && (!before || localDay(before.created_at) !== localDay(m.created_at));
            const follows = !newDay && before?.username === m.username && Date.parse(m.created_at) - Date.parse(before.created_at) < 300_000;
            return (
              <Fragment key={m.id}>
                {newDay && <li className="centre day">{localDay(m.created_at)}</li>}
                <li className="msg" data-mine={mine} data-follows={follows}>
                  {!follows && !mine && <p className="by"><Link href={`/user/${m.username}`}><b>{m.username}</b></Link>{m.staff && <span className="mod">Moderator</span>}</p>}
                  <div className="line">
                    <p className="bubble">{m.body}<span className="at"> <When at={m.created_at} only="time" /></span></p>
                    {!mine && <button type="button" className="dots" aria-label={`Options for ${m.username}'s message`} aria-expanded={menu === m.id} onClick={() => setMenu(menu === m.id ? null : m.id)}>⋯</button>}
                  </div>
                  {m.held && <p className="hint">Waiting for a moderator. Only you can see it.</p>}
                  {menu === m.id && (
                    <div className="msg-menu" ref={reveal}>
                      <p><b>Report it</b></p>
                      <div className="row">{REASONS.map(([value, label]) => <button key={value} type="button" className="button quiet" onClick={() => run(reportMessage(m.id, value), "Reported. A moderator will look at it.")}>{label}</button>)}</div>
                      <div className="row">
                        <button type="button" className="plain" onClick={() => run(blockAuthor(m.id), `You won't see messages from ${m.username} any more. You can undo that on the Rooms page.`, () => {
                          hidden.current.add(m.username);
                          setList((old) => old.filter((o) => o.username !== m.username));
                        })}>Block {m.username}</button>
                        {staff && <button type="button" className="plain" onClick={() => run(modMessage(m.id, "remove"), "Removed.")}>Remove message</button>}
                        {staff && !m.staff && <button type="button" className="plain" onClick={() => run(modMessage(m.id, "mute_hour"), `${m.username} is muted for an hour.`)}>Mute 1 hour</button>}
                        {staff && !m.staff && <button type="button" className="plain" onClick={() => run(modMessage(m.id, "mute_day"), `${m.username} is muted for a day.`)}>Mute 1 day</button>}
                        {staff && !m.staff && <Link href={`/mod/people/${m.username}?from=message:${m.id}`}>Strike or ban</Link>}
                      </div>
                    </div>
                  )}
                </li>
              </Fragment>
            );
          })}
        </ol>
        {unread > 0 && <button type="button" className="button jump" onClick={toEnd}>{unread} new {unread === 1 ? "message" : "messages"} ↓</button>}
      </div>
      <div className="composer">
        <p role="status" className="hint">{live === "no" ? "Reconnecting. New messages will show up when you're back." : note}</p>
        <p role="alert" className="error">{error}</p>
        {why ? <p className="closed-note">{why}</p> : (
          <form className="row" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <textarea aria-label="Your message" placeholder="Say something" rows={1} maxLength={500} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
            <button className="button" disabled={sending || !text.trim()}>Send</button>
          </form>
        )}
        {!why && (info.slow_seconds > 2 || text.length > 400) && (
          <p className="hint">{[info.slow_seconds > 2 && `Slow mode: one message every ${info.slow_seconds} seconds.`, text.length > 400 && `${500 - text.length} characters left.`].filter(Boolean).join(" ")}</p>
        )}
      </div>
    </div>
  );
}
