// No fetching here, so it can be tested on its own.
export type Showing = { id: number; starts_at: string; paused_at: string | null; minutes: number | null; now: string; by: string | null; people: number; joined?: boolean; skew?: number };

const two = (n: number) => String(n).padStart(2, "0");
/** "42 min in", "1h 5m in" */
export const minuteIn = (m: number) => (m < 60 ? `${m} min in` : `${Math.floor(m / 60)}h ${m % 60}m in`);
/** A countdown like "4:32", or a player's clock like "1:02:09". */
export function clock(seconds: number, player = false): string {
  const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h || player ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

export type Stage = { at: "before"; left: number } | { at: "play" | "on" | "paused" | "over"; seconds: number };
/** Where a showing is, by the server's clock in milliseconds. Null once it has ended by itself. */
export function stageOf(s: Showing, now: number): Stage | null {
  const seconds = ((s.paused_at ? Date.parse(s.paused_at) : now) - Date.parse(s.starts_at)) / 1000;
  if (seconds < 0) return { at: "before", left: Math.ceil(-seconds) };
  if (s.minutes && seconds >= s.minutes * 60) return seconds < s.minutes * 60 + 900 ? { at: "over", seconds } : null;
  if (!s.minutes && seconds >= 14_400) return null;
  return { at: s.paused_at ? "paused" : seconds < 12 ? "play" : "on", seconds };
}
