"use client";
import { useState, useTransition } from "react";

const REASONS = [["spoiler", "Spoiler that isn't hidden"], ["abuse", "Abuse or hate"], ["spam", "Spam or a dodgy link"], ["other", "Something else"]] as const;

/** `send` is a server action that already knows what's being reported. */
export function Report({ what, send }: { what: string; send: (reason: string, details: string) => Promise<{ error?: string }> }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  if (done) return <p role="status" className="hint">Reported. A moderator will look at it.</p>;
  if (!open) return <button type="button" className="plain" aria-label={`Report ${what}`} onClick={() => setOpen(true)}>Report</button>;
  return (
    <form className="report" action={(form) => start(async () => {
      const result = await send(String(form.get("reason") ?? ""), String(form.get("details") ?? "")).catch(() => ({ error: "That didn't send. Try again." }));
      if (result.error) setError(result.error); else setDone(true);
    })}>
      <fieldset>
        <legend>What&apos;s wrong with it?</legend>
        {REASONS.map(([value, label]) => <label key={value} className="check"><input type="radio" name="reason" value={value} required /> {label}</label>)}
      </fieldset>
      <label>Anything to add? <input name="details" maxLength={500} /></label>
      <p role="alert" className="error">{error}</p>
      <div className="row"><button className="button" disabled={busy}>{busy ? "Sending…" : "Send report"}</button><button type="button" className="plain" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
