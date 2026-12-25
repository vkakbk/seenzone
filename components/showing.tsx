"use client";
import { useEffect, useRef, useState } from "react";
import { joinShowing, startShowing, steerShowing } from "@/app/room-actions";
import { clock, stageOf, type Showing } from "@/lib/showing";
import { Icon } from "./icon";

const FAILED = "That didn't work. Check your connection and try again.";
const length = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`);
type Answer = { error?: string; showing?: Showing | null };

/** The shared countdown and clock at the top of a room. Nothing plays here: everyone uses their own screen. */
export function ShowingBar({ showing: s, me, staff, set }: { showing: Showing; me: string; staff: boolean; set: (s: Showing | null) => void }) {
  // The server's clock, because phones and laptops are often a few seconds apart.
  const [now, setNow] = useState(() => Date.parse(s.now));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const skew = s.skew ?? Date.parse(s.now) - Date.now();
    const tick = () => setNow(Date.now() + skew);
    const first = setTimeout(tick), timer = setInterval(tick, 250);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [s.now, s.skew]);
  const stage = stageOf(s, now), over = !stage;
  useEffect(() => { if (over) set(null); }, [over, set]);
  if (!stage) return null;
  const act = async (run: () => Promise<Answer>) => {
    setBusy(true); setError("");
    const r = await run().catch((): Answer => ({ error: FAILED }));
    setBusy(false);
    if (r.error) setError(r.error); else set(r.showing ?? null);
  };
  const leads = s.by === me || staff, at = stage.at;
  const people = `${s.people} ${s.people === 1 ? "person is" : "people are"} in`;
  const steer = (action: "pause" | "resume" | "end", name: string, sure?: string) => (
    <button type="button" className="button quiet small" disabled={busy} onClick={() => { if (!sure || confirm(sure)) void act(() => steerShowing(s.id, action)); }}>{name}</button>
  );
  return (
    <section className="showing" data-at={at} aria-label="Watching together">
      <div className="showing-main">
        {at === "before" ? <p><b role="timer" className="showing-clock">{clock(stage.left)}</b> <span>until everyone presses play</span></p>
          : at === "play" ? <p><b className="showing-clock">Press play now</b></p>
          : at === "over" ? <p><b>That&apos;s the end.</b> <span>What did everyone think?</span></p>
          : <p><b role="timer" className="showing-clock">{clock(stage.seconds, true)}</b> <span>{at === "paused" ? "Paused for everyone" : `in${s.minutes ? `, of ${length(s.minutes)}` : ""}`}</span></p>}
        <p className="hint">{people}{s.by && `, started by ${s.by === me ? "you" : s.by}`}{at === "on" && !s.joined && ". Coming in late? Skip to that time"}.</p>
      </div>
      <div className="row">
        {at !== "over" && (s.joined ? <button type="button" className="button quiet small" disabled={busy} onClick={() => act(() => joinShowing(s.id, false))}>Leave</button>
          : <button type="button" className="button small" disabled={busy} onClick={() => act(() => joinShowing(s.id, true))}>I&apos;m in</button>)}
        {leads && (at === "on" || at === "play") && steer("pause", "Pause")}
        {leads && at === "paused" && steer("resume", "Carry on")}
        {leads && steer("end", at === "before" ? "Call it off" : at === "over" ? "Close" : "End", at === "over" ? undefined : at === "before" ? "Call it off for everyone?" : "End it for everyone?")}
      </div>
      {"seconds" in stage && s.minutes && <div className="showing-line" aria-hidden="true"><i style={{ width: `${Math.min(100, stage.seconds / s.minutes / 0.6)}%` }} /></div>}
      <p role="status" className="sr">{at === "play" ? "Press play now" : at === "paused" ? "Paused for everyone" : at === "over" ? "That's the end" : ""}</p>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}

const WAITS = [2, 5, 10, 15];
export function StartShowing({ room, set, cancel }: { room: number; set: (s: Showing) => void; cancel: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <section ref={box} tabIndex={-1} className="showing" aria-label="Watch together" onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}>
      <div className="showing-main">
        <p><b>Press play at the same moment.</b> <span>Nothing plays here, so have it ready on your own screen.</span></p>
        <p className="hint">Messages from people who are in will say how far into it they were sent. Start in:</p>
      </div>
      <div className="row">
        {WAITS.map((m) => <button key={m} type="button" className="button small" disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          const r = await startShowing(room, m * 60).catch((): Answer => ({ error: FAILED }));
          setBusy(false);
          if (r.error) setError(r.error); else set(r.showing!);
        }}>{m} min</button>)}
        <button type="button" className="button quiet small" onClick={cancel}><Icon name="cross" size={16} />Cancel</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
