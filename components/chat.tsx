"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { blockAuthor, chatAccess, deleteMessage, editMessage, modMessage, postMessage, react, reportMessage, votePoll } from "@/app/room-actions";
import { splitMentions, typingName } from "@/lib/mentions";
import type { Message, RoomInfo } from "@/lib/rooms";
import { coverSpoilers, splitSpoilers } from "@/lib/spoilers";
import { minuteIn, type Showing } from "@/lib/showing";
import { bellChanged } from "./bell";
import { Icon } from "./icon";
import { Poll, PollForm } from "./poll";
import { Hidden } from "./review-text";
import { ShowingBar, StartShowing } from "./showing";
import { localDay, useHere, When } from "./when";

const PAGE = 50;
const REASONS = [["spoiler", "Spoiler for something else"], ["abuse", "Abuse or hate"], ["spam", "Spam"], ["other", "Something else"]] as const;
const EMOJI = [["👍", "Like"], ["❤️", "Love"], ["😂", "Funny"], ["😮", "Surprised"], ["😢", "Sad"], ["🔥", "Fire"]] as const;
const FIXABLE = 15 * 60_000; // how long a message can be fixed, as in the database
const REST = 5 * 60_000; // how long a tab can be out of sight before it stops listening
const CROWD = 20; // above this somebody is always typing, so nobody is told
const OOPS = "That didn't work. Check your connection and try again.";

const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

const fixable = (m: Message, me: string) => m.username === me && !m.poll && Date.now() - Date.parse(m.created_at) < FIXABLE;

/** Puts a fresh page from the server over what we have, so gaps fill in and removed messages go. */
function merge(old: Message[], fresh: Message[], older = false, justIn: (id: number) => boolean = () => false): Message[] {
  if (older) return [...fresh, ...old.filter((m) => !fresh.some((f) => f.id === m.id))];
  const first = fresh.length === PAGE ? fresh[0].id : 0;
  const last = fresh.at(-1)?.id ?? 0;
  if (old.length && first > old[old.length - 1].id) return fresh; // away so long that there's a gap
  // Messages sent at the same instant can be saved out of order, so one that came in while we were asking may be missing from the answer.
  const kept = old.filter((m) => m.id < first || m.id > last || (justIn(m.id) && !fresh.some((f) => f.id === m.id)));
  return [...kept, ...fresh].sort((a, b) => a.id - b.id);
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
  const [unread, setUnread] = useState(first.unread);
  const [since, setSince] = useState(first.last_read); // the last message read before this visit
  const [menu, setMenu] = useState<number | null>(null);
  const [hiddenNames, setHiddenNames] = useState(first.blocked); // the same list as below, for drawing
  const [reporting, setReporting] = useState(false);
  const [answering, setAnswering] = useState<Message | null>(null);
  const [canFix, setCanFix] = useState(false); // whether the open menu offers Edit
  const [fixing, setFixing] = useState<Message | null>(null);
  const [text, setText] = useState("");
  const [names, setNames] = useState<string[]>([]); // who has talked here, the latest first
  const [typing, setTyping] = useState<{ from: number; start: string } | null>(null);
  const [chosen, setChosen] = useState(0);
  const [asking, setAsking] = useState(false);
  const [showing, setShowing] = useState(first.showing);
  const [typers, setTypers] = useState<Record<string, number>>({}); // pages somebody is typing on, and when we last heard
  const [planning, setPlanning] = useState(false); // the watch together box is open
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const db = useRef<SupabaseClient | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const keep = useRef<number | null>(null); // distance from the bottom to hold while older messages load
  const hidden = useRef(new Set(first.blocked));
  const lastSent = useRef(0);
  const newest = useRef(0), firstId = useRef(0);
  const gone = useRef(new Set<number>());
  const arrived = useRef(new Map<number, number>()); // when each live message came in
  const marked = useRef(first.last_read ?? 0); // how far they've read, as far as the server knows
  const placed = useRef(false); // whether the room has been scrolled to where they left off
  const tab = useRef(""); // a made-up word for this page, so it knows its own typing
  const typedAt = useRef(0);
  const showingAt = useRef(0); // when the news about watching together last changed
  const touched = useRef(new Map<number, number>()); // when each message's votes or reactions last changed
  const draft = useRef(""); // what was half typed when they started fixing another message
  const box = useRef<HTMLTextAreaElement>(null);

  const add = useCallback((m: Message) => {
    if (hidden.current.has(m.username) || gone.current.has(m.id)) return;
    arrived.current.set(m.id, performance.now());
    setList((old) => (old.some((o) => o.id === m.id && !o.held) ? old : [...old.filter((o) => o.id !== m.id), m].sort((a, b) => a.id - b.id)));
    if (!atEnd.current && m.username !== me.username) setUnread((n) => n + 1);
  }, [me.username]);

  /** New votes or reactions on a message. Noted, so a refresh asked for earlier can't put the old ones back. */
  const update = useCallback((id: number, change: (m: Message) => Partial<Message>) => {
    touched.current.set(id, performance.now());
    setList((old) => old.map((m) => (m.id === id ? { ...m, ...change(m) } : m)));
  }, []);

  const drop = useCallback((id: number) => {
    gone.current.add(id);
    setList((old) => old.filter((m) => m.id !== id).map((m) => (m.reply_to === id ? { ...m, reply_name: null, reply_body: null } : m)));
  }, []);
  const reword = useCallback((id: number, body: string, held = false) => {
    update(id, () => ({ body, held, edited: true }));
    setList((old) => old.map((m) => (m.reply_to === id && m.reply_body ? { ...m, reply_body: body.slice(0, 140) } : m)));
  }, [update]);

  /** What the server says about watching together. Whether you're in it isn't in what everyone is sent. */
  const onShowing = useCallback((s: Showing | null, asked = Infinity) => {
    if (showingAt.current > asked) return; // a refresh asked for before the latest change
    if (asked === Infinity) showingAt.current = performance.now();
    setShowing((old) => s && { ...s, joined: s.joined ?? (old?.id === s.id ? old.joined : s.by === me.username) });
  }, [me.username]);

  /** Notes how far they've read, once the newest message is really on their screen. */
  const markRead = useCallback(() => {
    const id = newest.current;
    if (!db.current || !placed.current || !atEnd.current || id <= marked.current || document.visibilityState !== "visible") return;
    const before = marked.current;
    marked.current = id;
    void db.current.rpc("read_room", { p_room: room, p_last: id }).then(({ error: failed }) => { if (failed) marked.current = before; }); // tried again with the next check
  }, [room]);

  const catchUp = useCallback(async () => {
    const client = db.current;
    if (!client) return;
    const asked = performance.now();
    const [{ data: rooms }, { data: page }] = await Promise.all([client.rpc("room_info", { p_room: room }), client.rpc("list_messages", { p_room: room, p_before: null })]);
    const middle = Date.now() - (performance.now() - asked) / 2;
    const now = (rooms as RoomInfo[] | null)?.[0];
    if (now) {
      if (!now.can_read) return router.refresh();
      hidden.current = new Set(now.blocked);
      setHiddenNames(now.blocked);
      setInfo(now);
      onShowing(now.showing && { ...now.showing, skew: Date.parse(now.showing.now) - middle }, asked);
    }
    // More than a page went by while we were away: what we had is dropped, so it has to be loadable again.
    if (page?.length === PAGE && (page as Message[]).at(-1)!.id > newest.current) setMore(true);
    if (page) setList((old) => {
      const newer = new Map(old.filter((m) => (touched.current.get(m.id) ?? 0) >= asked).map((m) => [m.id, m]));
      const fresh = (page as Message[]).toReversed().filter((m) => !gone.current.has(m.id)).map((m) => {
        const had = newer.get(m.id);
        return had ? { ...m, body: had.body, held: had.held, edited: had.edited, votes: had.votes, my_vote: had.my_vote, reactions: had.reactions, my_reactions: had.my_reactions } : m;
      });
      return merge(old, fresh, false, (id) => (arrived.current.get(id) ?? 0) >= asked);
    });
  }, [room, router, onShowing]);

  useEffect(() => {
    bellChanged(); // they've come in, so this room's news has been read
    let ended = false;
    let retry: ReturnType<typeof setTimeout>, rest: ReturnType<typeof setTimeout>;
    let on = false, resting = false; // connected; and put aside because nobody's looking
    const start = async () => {
      const client = db.current ?? await connect().catch(() => null);
      if (ended) return;
      if (!client) { setLive("no"); retry = setTimeout(start, 5000); return; }
      db.current = client;
      client.channel(`room:${room}`, { config: { private: true } })
        .on("broadcast", { event: "message" }, ({ payload }) => {
          setTypers({}); // whoever is still typing shows up again in a moment
          gone.current.delete(payload.id); // held, then approved
          add(payload as Message);
          // Asking about the room marks its replies as read, so one you watch arrive doesn't ring later.
          if ((payload.reply_name === me.username || String(payload.body).toLowerCase().includes(`@${me.username}`)) && document.visibilityState === "visible") void catchUp();
        })
        .on("broadcast", { event: "remove" }, ({ payload }) => { if (payload.held_for !== me.username) drop(payload.id); }) // your own stays on your screen while it waits
        .on("broadcast", { event: "edit" }, ({ payload }) => reword(payload.id, payload.body))
        // Small news comes together, because in a full room every update is sent to everyone.
        .on("broadcast", { event: "news" }, ({ payload }) => {
          for (const m of payload.messages ?? []) update(m.id, () => ({ reactions: m.reactions, votes: m.votes }));
          if (payload.showing) onShowing({ ...(payload.showing as Showing), skew: Date.parse(payload.showing.now) - Date.now() });
          if (payload.people !== undefined) setInfo((old) => ({ ...old, people_here: payload.people }));
          const others = (payload.typing ?? []).filter((t: string) => t !== tab.current);
          if (others.length) setTypers((old) => ({ ...old, ...Object.fromEntries(others.map((t: string) => [t, Date.now()])) }));
        })
        .on("broadcast", { event: "showing" }, ({ payload }) => onShowing(payload.ended ? null : { ...(payload as Showing), skew: Date.parse(payload.now) - Date.now() }))
        .on("broadcast", { event: "room" }, () => void catchUp())
        .subscribe((status) => {
          if (ended || resting) return;
          on = status === "SUBSCRIBED";
          setLive(on ? "yes" : "no");
          if (!on) return;
          void catchUp().then(markRead); // anything said while we were away
          void client.rpc("room_names", { p_room: room }).then(({ data }) => { if (data && !ended) setNames(data as string[]); });
        });
    };
    void start();
    // A safety net, in case a live message goes missing.
    const again = () => { if (document.visibilityState === "visible") void catchUp().then(markRead); };
    const looked = () => {
      clearTimeout(rest);
      if (document.visibilityState !== "visible") { // looking away: what comes next is new
        if (atEnd.current) setSince(marked.current);
        rest = setTimeout(() => { if (db.current) { resting = true; on = false; void db.current.removeAllChannels(); } }, REST);
        return;
      }
      if (resting) { resting = false; void start(); }
      if (atEnd.current) placed.current = false; // back: start from the first new one
      again();
    };
    // Asked more often while the live connection is down, so the talk carries on.
    let turn = 0;
    const timer = setInterval(() => { if (++turn % 3 === 0 || !on) again(); }, 10_000);
    document.addEventListener("visibilitychange", looked);
    return () => {
      ended = true;
      clearTimeout(retry); clearTimeout(rest); clearInterval(timer);
      document.removeEventListener("visibilitychange", looked);
      if (atEnd.current) { setSince(marked.current); placed.current = false; } // this page is sometimes kept, and shown again later
      void db.current?.removeAllChannels();
      db.current = null;
    };
  }, [add, catchUp, drop, markRead, me.username, reword, room, onShowing, update]);

  useLayoutEffect(() => {
    document.body.classList.add("in-room");
    return () => document.body.classList.remove("in-room"); // also runs when this page is kept but hidden
  }, []);

  useLayoutEffect(() => {
    newest.current = list.at(-1)?.id ?? 0;
    firstId.current = list[0]?.id ?? 0;
    const el = log.current!, line = el.querySelector<HTMLElement>("[data-new]");
    if (!placed.current) {
      if (line) el.scrollTop = line.dataset.new === "0" ? 0 : line.offsetTop - 12; else el.scrollTop = el.scrollHeight;
      atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      placed.current = here; // the days are only written in once the browser is here, and they take up room
      const missed = line ? list.length - Number(line.dataset.new) : 0;
      requestAnimationFrame(() => setUnread((n) => (atEnd.current ? 0 : Math.max(n, missed))));
    } else if (keep.current !== null) { el.scrollTop = el.scrollHeight - keep.current; keep.current = null; }
    else if (atEnd.current) el.scrollTop = el.scrollHeight;
    const timer = setTimeout(markRead, 400); // a busy room is noted once, not once a message
    return () => clearTimeout(timer);
  }, [list, here, markRead]);
  // Stays at the newest message when the box below grows, the phone turns or its keyboard opens.
  useEffect(() => {
    const el = log.current!;
    const watch = new ResizeObserver(() => { if (placed.current && atEnd.current) el.scrollTop = el.scrollHeight; });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Somebody who stopped typing goes after a few seconds.
  useEffect(() => {
    if (!Object.keys(typers).length) return;
    const timer = setTimeout(() => setTypers((old) => Object.fromEntries(Object.entries(old).filter(([, at]) => at > Date.now() - 6000))), 1500);
    return () => clearTimeout(timer);
  }, [typers]);
  const tellTyping = () => {
    if (!db.current || info.people_here > CROWD || Date.now() - typedAt.current < 3500) return;
    typedAt.current = Date.now();
    tab.current ||= Math.random().toString(36).slice(2, 12).padEnd(8, "0");
    void db.current.rpc("typing", { p_room: room, p_tab: tab.current }).then(() => {});
  };

  const toEnd = () => { const el = log.current!; atEnd.current = true; el.scrollTop = el.scrollHeight; setUnread(0); };

  /** Loads back to where they left off, when that's more than a page ago. */
  const toWhereILeftOff = async () => {
    for (let i = 0; i < 10 && firstId.current > since!; i++) if (!(await older())) break;
    setTimeout(() => log.current?.querySelector("[data-new]")?.scrollIntoView({ block: "start" }));
  };

  const older = async () => {
    // Pressed before the chat has finished connecting: give it a moment.
    for (let i = 0; !db.current && i < 50; i++) await new Promise((done) => setTimeout(done, 100));
    const client = db.current;
    if (!client) { setError(OOPS); return false; }
    setError("");
    const { data, error: failed } = await client.rpc("list_messages", { p_room: room, p_before: firstId.current || null });
    if (failed) { setError(OOPS); return false; }
    const page = (data as Message[]).toReversed();
    const el = log.current!;
    keep.current = el.scrollHeight - el.scrollTop;
    setMore(page.length === PAGE);
    firstId.current = page[0]?.id ?? firstId.current;
    setList((old) => merge(old, page, true));
    return page.length === PAGE;
  };

  const send = async (question?: string, poll?: string[]) => {
    const body = question ?? text.trim();
    const to = poll ? null : answering;
    if (!body || sending) return;
    setSending(true); setError(""); setNote("");
    // The normal two-second gap is waited out quietly. Longer slow modes explain themselves.
    const gap = info.slow_seconds <= 2 ? lastSent.current + info.slow_seconds * 1000 + 50 - Date.now() : 0;
    if (gap > 0) await new Promise((done) => setTimeout(done, gap));
    const r = await postMessage(room, body, to?.id ?? null, poll ?? null).catch(() => ({ error: "That didn't send. Check your connection and try again." }) as Awaited<ReturnType<typeof postMessage>>);
    setSending(false);
    if (r.error) { if (to && r.error.includes("has gone")) setAnswering(null); return setError(r.error); } // what they typed stays put
    lastSent.current = Date.now(); typedAt.current = 0;
    if (poll) setAsking(false); else setText("");
    atEnd.current = true;
    add({ id: r.id!, username: me.username, staff: me.staff, body, held: r.held, mine: true, created_at: r.created_at!, minute: r.minute, reply_to: to?.id, reply_name: to?.username, reply_body: to?.body.slice(0, 140), poll, votes: poll?.map(() => 0) });
    if (!poll) setAnswering(null);
  };

  const run = async (act: Promise<{ error?: string }>, done: string, then?: () => void) => {
    const r = await act.catch(() => ({ error: OOPS }));
    setError(r.error ?? "");
    if (r.error) return;
    setMenu(null); setNote(done); then?.();
  };

  const mark = async (m: Message, emoji: string) => {
    const on = !m.my_reactions?.includes(emoji);
    setMenu(null); setError("");
    const r = await react(m.id, emoji, on).catch(() => ({ error: OOPS }) as Awaited<ReturnType<typeof react>>);
    if (r.error) return setError(r.error);
    const mine = (had: string[] = []) => (on ? [...new Set([...had, emoji])] : had.filter((e) => e !== emoji));
    update(m.id, (o) => ({ reactions: r.reactions, my_reactions: mine(o.my_reactions) }));
  };
  const vote = async (m: Message, choice: number) => {
    setError("");
    const r = await votePoll(m.id, choice).catch(() => ({ error: OOPS }) as Awaited<ReturnType<typeof votePoll>>);
    if (r.error) return setError(r.error);
    update(m.id, () => ({ votes: r.votes, my_vote: choice }));
  };
  const fix = (m: Message) => {
    if (!fixing) draft.current = text;
    setFixing(m); setAnswering(null); setTyping(null); setMenu(null); setError(""); setNote(""); setText(m.body);
    setTimeout(() => { box.current?.focus(); box.current?.setSelectionRange(m.body.length, m.body.length); });
  };
  const stopFixing = () => { setFixing(null); setText(draft.current); draft.current = ""; setError(""); box.current?.focus(); };
  const saveFix = async () => {
    const m = fixing!;
    if (!text.trim() || sending) return;
    if (text.trim() === m.body) return stopFixing();
    setSending(true); setError("");
    const r = await editMessage(m.id, text).catch(() => ({ error: OOPS }) as Awaited<ReturnType<typeof editMessage>>);
    setSending(false);
    if (r.error) return setError(r.error);
    reword(m.id, r.body!, r.held);
    stopFixing();
    if (r.held) setNote("Saved. A moderator will check it before others see it.");
  };
  const answer = (m: Message) => { if (fixing) stopFixing(); setAnswering(m); setMenu(null); box.current?.focus(); };
  const show = (id: number) => {
    const el = log.current?.querySelector<HTMLElement>(`[data-id="${id}"]`);
    if (!el) return setNote("That message is further back. Press Earlier messages to find it.");
    el.scrollIntoView({ block: "center" });
    el.focus();
  };

  const talkers = [...new Set([...list.toReversed().map((m) => m.username), ...names])].filter((n) => n !== me.username && !hiddenNames.includes(n));
  const known = new Set([...talkers, me.username]);
  const matches = typing ? talkers.filter((n) => n.startsWith(typing.start) && n !== typing.start).slice(0, 5) : [];
  const pick = (name: string) => {
    const el = box.current!, before = `${text.slice(0, typing!.from)}@${name} `;
    setText(before + text.slice(el.selectionStart).trimStart());
    setTyping(null);
    setTimeout(() => { el.focus(); el.setSelectionRange(before.length, before.length); });
  };
  const plain = (body: string) => splitMentions(body, known).map((p, i) => (p.name ? <Link key={i} href={`/user/${p.name}`} className="mention" data-me={p.name === me.username}>{p.text}</Link> : p.text));
  const firstNew = since === null ? -1 : list.findIndex((m) => m.id > since && m.username !== me.username);
  const words = (body: string) => splitSpoilers(body).map((p, i) => (p.spoiler ? <Hidden key={i}>{p.text}</Hidden> : <Fragment key={i}>{plain(p.text)}</Fragment>));
  /** Covers the words they've selected, as in reviews. */
  const hide = () => {
    const el = box.current!, from = el.selectionStart, to = el.selectionEnd;
    el.focus();
    if (!text.slice(from, to).trim()) return setNote("Select the words you want to hide first, then press this.");
    if (text.length > 496) return setNote("There's no room left to hide anything. Make it shorter.");
    setNote("Those words are blurred until someone taps them.");
    setText(`${text.slice(0, from)}>!${text.slice(from, to)}!<${text.slice(to)}`);
    setTimeout(() => el.setSelectionRange(to + 4, to + 4));
  };

  const busyTyping = Object.keys(typers).length;
  const why = info.muted_until ? <>A moderator has muted you until <When at={info.muted_until} />. You can still read.</>
    : info.state === "locked" ? "A moderator has locked this room. You can read it but not post."
    : info.state === "quiet" ? "This room went quiet, so it's read-only. Ask for it again on the title's page to reopen it."
    : null;

  return (
    <div className="chat">
      <div className="here">
        <p className="live">{info.people_here > 1 ? `${info.people_here} people here now` : "Just you here now"}</p>
        {!showing && !planning && !why && <button type="button" className="button quiet small" onClick={() => setPlanning(true)}><Icon name="play" size={16} />Watch together</button>}
      </div>
      {showing ? <ShowingBar key={showing.id} showing={showing} me={me.username} staff={staff} set={onShowing} />
        : planning && !why && <StartShowing room={room} set={(s) => { onShowing(s); setPlanning(false); }} cancel={() => setPlanning(false)} />}
      <div className="log-frame">
        <div ref={log} className="log" role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          if (atEnd.current && unread) setUnread(0);
          if (atEnd.current) markRead();
        }}>
          {more && <div className="centre">{firstNew === 0 && list[0].id > since! ? <button type="button" className="button quiet" onClick={toWhereILeftOff}>Go to where you left off</button> : <button type="button" className="button quiet" onClick={older}>Earlier messages</button>}</div>}
          {!list.length && <div className="centre">Nobody has said anything yet. Go first.</div>}
          {list.map((m, i) => {
            const before = list[i - 1];
            const mine = m.username === me.username;
            const newDay = here && (!before || localDay(before.created_at) !== localDay(m.created_at));
            const follows = !newDay && i !== firstNew && before?.username === m.username && Date.parse(m.created_at) - Date.parse(before.created_at) < 300_000;
            return (
              <Fragment key={m.id}>
                {newDay && <div className="centre day">{localDay(m.created_at)}</div>}
                {i === firstNew && <div className="new-line" data-new={i}><span>New since you were here</span></div>}
                <div className="msg" data-mine={mine} data-follows={follows} data-id={m.id} tabIndex={-1}>
                  {!follows && !mine && <p className="by"><Link href={`/user/${m.username}`}><b>{m.username}</b></Link>{m.staff && <span className="mod">Moderator</span>}</p>}
                  <div className="line">
                    <div className="bubble" data-poll={!!m.poll}>
                      {m.reply_to && (m.reply_name && m.reply_body && !hiddenNames.includes(m.reply_name)
                        ? <button type="button" className="quote" onClick={() => show(m.reply_to!)}><b><span className="sr">In reply to </span>{m.reply_name}<span className="sr">: </span></b><span>{coverSpoilers(m.reply_body)}</span></button>
                        : <span className="quote">A message that isn&apos;t here any more</span>)}
                      <p>{words(m.body)}<span className="at"> <When at={m.created_at} only="time" />{m.minute != null && `, ${minuteIn(m.minute)}`}{m.edited && ", edited"}</span></p>
                      {m.poll && <Poll m={m} seen={info.seen} stopped={!!why} vote={(choice) => void vote(m, choice)} />}
                    </div>
                    {!m.held && <button type="button" className="dots" aria-label={mine ? "Options for your message" : `Options for ${m.username}'s message`} aria-expanded={menu === m.id} onClick={() => { setReporting(false); setCanFix(fixable(m, me.username)); setMenu(menu === m.id ? null : m.id); }}>⋯</button>}
                  </div>
                  {m.reactions && Object.keys(m.reactions).length > 0 && (
                    <div className="reactions">
                      {EMOJI.filter(([e]) => m.reactions![e]).map(([e, label]) => (
                        <button key={e} type="button" aria-pressed={!!m.my_reactions?.includes(e)} aria-label={`${label}, ${m.reactions![e]}`} disabled={!!why} onClick={() => mark(m, e)}><span aria-hidden="true">{e}</span> {m.reactions![e]}</button>
                      ))}
                    </div>
                  )}
                  {m.held && <p className="hint">Waiting for a moderator. Only you can see it.</p>}
                  {menu === m.id && (
                    <div className="msg-menu" ref={reveal}>
                      {!why && <div className="pick" role="group" aria-label="React">{EMOJI.map(([e, label]) => <button key={e} type="button" aria-label={label} title={label} aria-pressed={!!m.my_reactions?.includes(e)} onClick={() => mark(m, e)}>{e}</button>)}</div>}
                      {reporting && <p><b>What&apos;s wrong with it?</b></p>}
                      {reporting && <div className="row">{REASONS.map(([value, label]) => <button key={value} type="button" className="button quiet" onClick={() => run(reportMessage(m.id, value), "Reported. A moderator will look at it.")}>{label}</button>)}</div>}
                      <div className="row">
                        {!why && <button type="button" className="plain" onClick={() => answer(m)}>Reply</button>}
                        {canFix && !why && <button type="button" className="plain" onClick={() => fix(m)}>Edit</button>}
                        {mine && <button type="button" className="plain" onClick={() => { if (confirm("Delete this message for everyone?")) void run(deleteMessage(m.id), "Deleted.", () => { if (fixing?.id === m.id) stopFixing(); if (answering?.id === m.id) setAnswering(null); drop(m.id); }); }}>Delete</button>}
                        {!mine && !reporting && <button type="button" className="plain" onClick={() => setReporting(true)}>Report</button>}
                        {!mine && <button type="button" className="plain" onClick={() => run(blockAuthor(m.id), `You won't see messages from ${m.username} any more. You can undo that on the Rooms page.`, () => {
                          hidden.current.add(m.username);
                          setList((old) => old.filter((o) => o.username !== m.username));
                          setHiddenNames([...hidden.current]);
                        })}>Block {m.username}</button>}
                        {staff && <button type="button" className="plain" onClick={() => run(modMessage(m.id, "remove"), "Removed.")}>Remove message</button>}
                        {staff && !mine && !m.staff && <button type="button" className="plain" onClick={() => run(modMessage(m.id, "mute_hour"), `${m.username} is muted for an hour.`)}>Mute 1 hour</button>}
                        {staff && !m.staff && <button type="button" className="plain" onClick={() => run(modMessage(m.id, "mute_day"), `${m.username} is muted for a day.`)}>Mute 1 day</button>}
                        {staff && !m.staff && <Link className="plain" href={`/mod/people/${m.username}?from=message:${m.id}`}>Strike or ban</Link>}
                      </div>
                    </div>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
        {unread > 0 && <button type="button" className="button jump" onClick={toEnd}>{unread} new {unread === 1 ? "message" : "messages"} ↓</button>}
      </div>
      <div className="composer">
        <div className="line-under">
          <p role="status" className="hint">{live === "no" ? "Reconnecting. New messages will show up when you're back." : note}</p>
          {live !== "no" && !note && busyTyping > 0 && <p className="hint typing"><span aria-hidden="true"><i /><i /><i /></span>{busyTyping === 1 ? "Someone is typing" : busyTyping < 5 ? `${busyTyping} people are typing` : "Several people are typing"}</p>}
        </div>
        <p role="alert" className="error">{error}</p>
        {why ? <p className="closed-note">{why}</p> : asking ? <PollForm busy={sending} post={(q, c) => void send(q, c)} cancel={() => { setAsking(false); setError(""); }} /> : (
          <>
          {fixing && <div className="answering"><p><b>Editing your message</b><span>{coverSpoilers(fixing.body)}</span></p><button type="button" className="dots" aria-label="Stop editing" onClick={stopFixing}>×</button></div>}
          {answering && <div className="answering"><p><b>Replying to {answering.username === me.username ? "yourself" : answering.username}</b><span>{coverSpoilers(answering.body)}</span></p><button type="button" className="dots" aria-label="Cancel reply" onClick={() => { setAnswering(null); box.current?.focus(); }}>×</button></div>}
          {matches.length > 0 && <div className="names" id="names" role="listbox" aria-label="Mention someone">{matches.map((n, i) => <button key={n} type="button" id={`name-${i}`} role="option" tabIndex={-1} aria-selected={i === chosen} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(n)}>@{n}</button>)}</div>}
          <form className="row" onSubmit={(e) => { e.preventDefault(); void (fixing ? saveFix() : send()); }}>
            {info.seen && !fixing && !text ? <button type="button" className="button quiet poll-start" aria-label="Start a poll" title="Start a poll" onClick={() => { setAsking(true); setAnswering(null); setError(""); setNote(""); }}><Icon name="poll" /></button>
              : <button type="button" className="button quiet poll-start" aria-label="Hide selected words" title="Hide selected words" onPointerDown={(e) => e.preventDefault()} onClick={hide}><Icon name="hide" /></button>}
            <textarea ref={box} aria-label="Your message" aria-autocomplete="list" aria-controls={matches.length ? "names" : undefined} aria-activedescendant={matches.length ? `name-${chosen}` : undefined} placeholder="Say something" rows={1} maxLength={500} value={text} onChange={(e) => { setText(e.target.value); if (e.target.value && !fixing) tellTyping(); setTyping(typingName(e.target.value, e.target.selectionStart)); setChosen(0); }} onBlur={() => setTyping(null)}
              onKeyDown={(e) => {
                if (matches.length && !e.nativeEvent.isComposing) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return setChosen((chosen + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length); }
                  if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return pick(matches[chosen]); }
                  if (e.key === "Escape") return setTyping(null);
                }
                if (e.key === "Escape") { if (fixing) stopFixing(); else setAnswering(null); }
                // Up in an empty box edits your last message, as in other chats.
                if (e.key === "ArrowUp" && !text && !fixing) { const last = list.findLast((m) => fixable(m, me.username)); if (last) { e.preventDefault(); fix(last); } }
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void (fixing ? saveFix() : send()); } }} />
            <button className="button" disabled={sending || !text.trim()}>{fixing ? "Save" : "Send"}</button>
          </form>
          </>
        )}
        {!why && !asking && (info.slow_seconds > 2 || text.length > 400) && (
          <p className="hint">{[info.slow_seconds > 2 && `Slow mode: one message every ${info.slow_seconds} seconds.`, text.length > 400 && `${500 - text.length} characters left.`].filter(Boolean).join(" ")}</p>
        )}
      </div>
    </div>
  );
}
