"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { changeDates, type DateChange } from "@/app/diary-actions";
import { dayText, localToday } from "@/lib/dates";
import type { Dates } from "@/lib/diary";
import type { MediaType } from "@/lib/filters";
import { Icon } from "./icon";

/** When you watched something, with a way to correct it or add another time. */
export function WatchDates({ type, id, season, dates }: { type: MediaType; id: number; season: number | null; dates: Dates }) {
  const [form, setForm] = useState<"set" | "again" | null>(null);
  const [today, setToday] = useState("");
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const input = useRef<HTMLInputElement>(null), opener = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (form) input.current?.focus(); }, [form]);

  const open = (what: "set" | "again", button: HTMLButtonElement) => { opener.current = button; setToday(localToday()); setError(""); setForm(what); };
  const close = () => { setForm(null); setTimeout(() => opener.current?.focus()); };
  const save = (what: DateChange["what"], day: string | null) => start(async () => {
    setError("");
    const r = await changeDates({ type, id, season, what, day }).catch(() => ({ error: "That didn't save. Check your connection and try again." }));
    if (r.error) setError(r.error);
    else if (what !== "remove") close();
  });

  const { from, to, items, undated, again } = dates, film = type === "movie";
  const when = !from ? "You don't remember when you watched this" : from === to ? `Watched ${dayText(from)}` : `Watched between ${dayText(from)} and ${dayText(to!)}`;
  return (
    <div className="watch-dates">
      <p><Icon name="calendar" size={18} /><span>{when}{from && undated > 0 && `, and ${undated} without a date`}</span></p>
      {again.length > 0 && (
        <ul aria-label="Watched again">
          {again.map((d) => <li key={d}>Again {dayText(d)}<button type="button" className="remove" aria-label={`Remove ${dayText(d)}`} disabled={busy} onClick={() => save("remove", d)}><Icon name="cross" size={16} /></button></li>)}
        </ul>
      )}
      {form ? (
        <form onSubmit={(e) => { e.preventDefault(); save(form, String(new FormData(e.currentTarget).get("day"))); }} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
          <label>{form === "again" ? "When did you watch it again?" : film ? "When did you watch it?" : `One date for ${items === 1 ? "the episode" : `all ${items} episodes`} you've marked`}
            <input ref={input} key={form} type="date" name="day" required min="1900-01-01" max={today} defaultValue={form === "set" && from === to && from ? from : today} /></label>
          <span className="row">
            <button className="button small" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            {form === "set" && <button type="button" className="button quiet small" disabled={busy} onClick={() => save("set", null)}>I don&apos;t remember</button>}
            <button type="button" className="plain" onClick={close}>Cancel</button>
          </span>
        </form>
      ) : (
        <span className="row">
          <button type="button" className="button quiet small" onClick={(e) => open("set", e.currentTarget)}>{film ? "Change date" : "Change dates"}</button>
          <button type="button" className="button quiet small" onClick={(e) => open("again", e.currentTarget)}>Watched it again</button>
        </span>
      )}
      <p role="alert" className="error">{error}</p>
    </div>
  );
}
