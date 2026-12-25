"use client";
import { useState, useTransition } from "react";
import type { Outcome } from "@/app/people-actions";

/** A form that runs one server action. What you typed stays put if it fails. */
export function ActForm({ act, children, className, sure, keep }: { act: (form: FormData) => Promise<Outcome>; children: React.ReactNode; className?: string; sure?: string; keep?: boolean }) {
  const [result, setResult] = useState<Outcome>({});
  const [busy, start] = useTransition();
  return (
    <form className={className} onSubmit={(e) => {
      e.preventDefault();
      if (sure && !confirm(sure)) return;
      const form = e.currentTarget;
      const data = new FormData(form, (e.nativeEvent as SubmitEvent).submitter);
      start(async () => {
        const r = await act(data).catch(() => ({ error: "That didn't work. Check your connection and try again." }));
        setResult(r);
        if (!r.error && !keep) form.reset();
      });
    }}>
      <fieldset disabled={busy} className="bare">{children}</fieldset>
      <p role="alert" className="error">{result.error}</p>
      <p role="status" className="done">{result.done}</p>
    </form>
  );
}
