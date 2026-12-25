"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";

export type Pill = { href: string; name: string; on: boolean };

/** Choices in a row. On a phone they slide sideways in one line, with the chosen one in view. */
export function Pills({ label, items, scroll }: { label: string; items: Pill[]; scroll?: boolean }) {
  const row = useRef<HTMLElement>(null), chosen = items.find((i) => i.on)?.href;
  useEffect(() => {
    const nav = row.current, on = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [chosen]);
  return (
    <nav ref={row} className="seasons one-line" aria-label={label}>
      {items.map((i) => <Link key={i.href} href={i.href} scroll={scroll} aria-current={i.on ? "page" : undefined}>{i.name}</Link>)}
    </nav>
  );
}
