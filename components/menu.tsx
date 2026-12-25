"use client";
import Image from "next/image";
import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { COLOURS, type Look } from "./avatar";

/** The round button at the top right, and what opens under it. */
export function Menu({ name, colour, picture, news, children }: Look & { news: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <>
      <button type="button" className="who" popoverTarget="account-menu" aria-label={`Account menu for ${name}${news ? `, ${news} new` : ""}`} data-initial={picture ? "" : name[0].toUpperCase()} style={{ background: COLOURS[colour]?.[0] }}>
        {picture && <Image src={`https://image.tmdb.org/t/p/w154${picture}`} alt="" width={44} height={44} unoptimized />}
        <span className="sr">{name}</span>{news > 0 && <b className="badge">{news}</b>}
      </button>
      <div id="account-menu" popover="auto" ref={box} className="menu" onClick={(e) => { if ((e.target as Element).closest("a")) box.current?.hidePopover(); }}>
        <p>{name}</p>
        <Link href={`/user/${name}`}>Your profile</Link>
        {children}
      </div>
    </>
  );
}
