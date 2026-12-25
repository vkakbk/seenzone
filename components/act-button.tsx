"use client";
import { useState, useTransition } from "react";

/** A button that runs one server action and says so if it fails. */
export function ActButton({ act, children, className = "button quiet", label, sure }: {
  act: () => Promise<{ error?: string }>; children: React.ReactNode; className?: string; label?: string; sure?: string;
}) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  return (
    <>
      <button type="button" className={className} aria-label={label} disabled={busy} onClick={() => {
        if (sure && !confirm(sure)) return;
        start(async () => { setError((await act().catch(() => ({ error: "That didn't work. Try again." }))).error ?? ""); });
      }}>{children}</button>
      {error && <span role="alert" className="error">{error}</span>}
    </>
  );
}
