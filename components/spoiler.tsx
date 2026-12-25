"use client";
import { useRef, useState } from "react";

/** Blurs text until it's tapped. */
export function Spoiler({ children, label }: { children: string; label: string }) {
  const [open, setOpen] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);
  return (
    <div className="spoiler" data-open={open}>
      <p ref={textRef} tabIndex={-1} aria-hidden={!open}>{children}</p>
      {!open && (
        <button type="button" aria-label={`Spoiler. Tap to see: ${label}`} onClick={() => { setOpen(true); textRef.current?.focus({ preventScroll: true }); }}>
          <span>Spoiler. Tap to see</span>
        </button>
      )}
    </div>
  );
}
