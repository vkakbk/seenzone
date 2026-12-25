"use client";
import { useSyncExternalStore } from "react";

const never = () => () => {};
/** False on the server and for the first paint, because only the browser knows the reader's time zone. */
export const useHere = () => useSyncExternalStore(never, () => true, () => false);

const DATE = { day: "numeric", month: "short", year: "numeric" } as const;
const TIME = { hour: "numeric", minute: "2-digit" } as const;
const write = (at: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { hour12: true, ...options }).format(new Date(at));

export const localDay = (at: string) => write(at, DATE);

/** A date and time in the reader's own time zone. */
export function When({ at, only }: { at: string; only?: "time" }) {
  const here = useHere();
  const text = only ? (here ? write(at, TIME) : "") : here ? write(at, { ...DATE, ...TIME }) : write(at, { ...DATE, timeZone: "UTC" });
  return <time dateTime={at}>{text}</time>;
}
