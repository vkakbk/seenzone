"use client";
import { useSyncExternalStore } from "react";

const never = () => () => {};
/** False on the server and for the first paint, because only the browser knows the reader's time zone. */
export const useHere = () => useSyncExternalStore(never, () => true, () => false);

const JUST_DATE = { day: "numeric", month: "short", year: "numeric" } as const;
const WITH_DAY = { weekday: "long", day: "numeric", month: "short" } as const;
const TIME = { hour: "numeric", minute: "2-digit" } as const;
const write = (at: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { hour12: true, ...options }).format(new Date(at));

export const localDay = (at: string) => write(at, JUST_DATE);

/** A date and time in the reader's own time zone. */
export function When({ at, only, weekday }: { at: string; only?: "time" | "date"; weekday?: boolean }) {
  const here = useHere();
  const DATE = weekday ? WITH_DAY : JUST_DATE;
  const text = only === "date" ? write(at, here ? DATE : { ...DATE, timeZone: "UTC" }) : only ? (here ? write(at, TIME) : "") : here ? write(at, { ...DATE, ...TIME }) : write(at, { ...DATE, timeZone: "UTC" });
  return <time dateTime={at}>{text}</time>;
}
