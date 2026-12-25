"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { readBell } from "@/app/bell-actions";
import { Icon } from "./icon";

const CHANGED = "bell-changed";

/** The bell at the top. Looks again on every page, when you come back to the tab, and once a minute. */
export function Bell({ first }: { first: number }) {
  const path = usePathname();
  const [n, setN] = useState(first);
  useEffect(() => {
    let gone = false;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await fetch("/bell").then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!gone && typeof r?.n === "number") setN(r.n);
    };
    void look();
    const timer = setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    window.addEventListener(CHANGED, look);
    return () => { gone = true; clearInterval(timer); document.removeEventListener("visibilitychange", look); window.removeEventListener(CHANGED, look); };
  }, [path]);
  return (
    <Link href="/notifications" className="bell" aria-label={n ? `Notifications, ${n} new` : "Notifications"} title="Notifications">
      <Icon name="bell" size={24} />{n > 0 && <b className="badge" aria-hidden="true">{n > 99 ? "99+" : n}</b>}
    </Link>
  );
}

/** Tells the bell to look again. */
export const bellChanged = () => window.dispatchEvent(new Event(CHANGED));

/** On the notifications page: everything shown has now been seen. */
export function ReadBell({ until }: { until: string }) {
  useEffect(() => { void readBell(until).then(bellChanged).catch(() => {}); }, [until]);
  return null;
}
