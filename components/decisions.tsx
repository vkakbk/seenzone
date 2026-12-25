"use client";
import { useState, useTransition } from "react";
import { decide, type Decision } from "@/app/review-actions";

export function Decisions({ id, choices }: { id: number; choices: { action: Decision; label: string; main?: boolean }[] }) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  return (
    <div>
      <div className="row">
        {choices.map((c) => (
          <button key={c.action} type="button" className={c.main ? "button" : "button quiet"} disabled={busy} onClick={() => start(async () => {
            const r = await decide(id, c.action).catch(() => ({ error: "That didn't work. Try again." }));
            setError(r.error ?? "");
          })}>{c.label}</button>
        ))}
      </div>
      <p role="alert" className="error">{error}</p>
    </div>
  );
}
