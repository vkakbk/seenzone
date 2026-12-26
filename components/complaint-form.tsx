"use client";
import { useActionState } from "react";
import { complain, type ComplaintState } from "@/app/complaint-actions";
import { KINDS } from "@/lib/complaints";

export function ComplaintForm({ about }: { about: string }) {
  const [state, action, busy] = useActionState<ComplaintState, FormData>(complain, { link: about });
  return (
    <form action={action} className="notice editor complaint">
      <label>What&apos;s it about?
        <select key={state.kind} name="kind" required defaultValue={state.kind ?? ""}>
          <option value="" disabled>Choose one</option>
          {KINDS.map(([k, words]) => <option key={k} value={k}>{words}</option>)}
        </select>
      </label>
      <label>Where is it? (optional)<input name="link" maxLength={300} defaultValue={state.link} placeholder="The page's address, or a username" /></label>
      <label>What&apos;s wrong?<textarea name="words" rows={6} required minLength={10} maxLength={3000} defaultValue={state.words} /></label>
      <label>Your name (optional)<input name="name" maxLength={100} autoComplete="name" defaultValue={state.name} /></label>
      <label>Your email (optional)<input name="email" type="email" maxLength={254} autoComplete="email" defaultValue={state.email} aria-describedby="ce" /></label>
      <p id="ce" className="hint">Only if you&apos;d like us to be able to write to you. The answer goes on a private page you&apos;ll get a link to.</p>
      <p role="alert" className="error">{state.error}</p>
      <button className="button" disabled={busy}>{busy ? "Sending…" : "Send complaint"}</button>
    </form>
  );
}
