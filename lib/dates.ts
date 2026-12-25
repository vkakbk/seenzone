// Days without a time, written "2026-12-25". No fetching here, so it can be tested on its own.
const write = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(`${day}T00:00:00Z`));

export const dayText = (day: string) => write(day, { day: "numeric", month: "short", year: "numeric" });
export const weekdayText = (day: string) => write(day, { weekday: "long", day: "numeric", month: "long" });
export const monthText = (month: string) => write(`${month}-01`, { month: "long", year: "numeric" });

export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d$/.test(v) && isDay(`${v}-01`);

/** Today where this code is running. In the browser that's the person's own day. */
export const localToday = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

/** This month, and the last one anybody could be in: the next month has already begun for some people. */
export const thisMonth = (now = new Date()) => ({ now: now.toISOString().slice(0, 7), latest: new Date(now.getTime() + 14 * 3_600_000).toISOString().slice(0, 7) });

export function stepMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number), n = y * 12 + m - 1 + by;
  return `${String(Math.floor(n / 12)).padStart(4, "0")}-${String((n % 12) + 1).padStart(2, "0")}`;
}

/** The days of a month, and how many blank squares come before the 1st in a week that starts on Monday. */
export function monthDays(month: string) {
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate(), blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  return { blanks, days: Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`) };
}

/** [1, 2, 3, 5] becomes "episodes 1–3, 5". */
export function episodesText(numbers: number[]) {
  const runs: [number, number][] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return `episode${numbers.length === 1 ? "" : "s"} ${runs.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(", ")}`;
}
