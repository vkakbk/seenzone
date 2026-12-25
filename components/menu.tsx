"use client";
import { useRef, type ReactNode } from "react";

/** The round button at the top right, and what opens under it. */
export function Menu({ name, news, children }: { name: string; news: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <>
      <button type="button" className="who" popoverTarget="account-menu" aria-label={`Account menu for ${name}${news ? `, ${news} new` : ""}`} data-initial={name[0].toUpperCase()}>
        <span className="sr">{name}</span>{news > 0 && <b className="badge">{news}</b>}
      </button>
      <div id="account-menu" popover="auto" ref={box} className="menu" onClick={(e) => { if ((e.target as Element).closest("a")) box.current?.hidePopover(); }}>
        <p>{name}</p>
        {children}
      </div>
    </>
  );
}
