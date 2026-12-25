"use client";
import { useEffect, useId, useRef, useState } from "react";
import { rate } from "@/app/account-actions";
import type { MediaType } from "@/lib/filters";
import { Icon } from "./icon";

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Ten stars. Real radio buttons underneath, so arrow keys and screen readers work. */
export function Stars({ type, id, season, name, initial }: { type: MediaType; id: number; season: number | null; name: string; initial: number | null }) {
  const [value, setValue] = useState(initial);
  const [note, setNote] = useState<{ error?: string; done?: string }>({});
  const group = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saved = useRef(initial);
  useEffect(() => () => clearTimeout(timer.current), []);

  const choose = (next: number | null) => {
    setValue(next);
    setNote({});
    clearTimeout(timer.current);
    // A short wait, so moving along with the arrow keys saves once.
    timer.current = setTimeout(async () => {
      const r = await rate({ type, id, season, value: next }).catch(() => ({ error: "That didn't save. Check your connection." }));
      if (r.error) setValue(saved.current);
      else saved.current = next;
      setNote(r.error ? { error: r.error } : { done: next ? "Saved" : "Rating removed" });
    }, 350);
  };

  return (
    <fieldset className="stars">
      <legend>Your rating of {name}</legend>
      <div className="row">
        <div className="star-row">
          {ALL.map((n) => (
            <label key={n} data-on={value !== null && n <= value}>
              <input type="radio" className="sr" name={group} value={n} checked={value === n} onChange={() => choose(n)} />
              <Icon name="star" size={26} /><span className="sr">{n} out of 10</span>
            </label>
          ))}
        </div>
        <span className="soft">{value ? <><b>{value}</b>/10</> : "Tap a star"}</span>
        {value !== null && <button type="button" className="plain" onClick={() => choose(null)}>Remove</button>}
        <span role="status" className="hint">{note.done}</span>
      </div>
      <p role="alert" className="error">{note.error}</p>
    </fieldset>
  );
}
