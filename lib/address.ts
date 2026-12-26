// Telling visitors apart by their internet address.
type Headers = { get(name: string): string | null };

/**
 * The host puts the visitor's address in this header. Vercel replaces anything a visitor writes there themselves. Other hosts add to the
 * end of it, so the last one is the one to trust.
 */
export const addressOf = (headers: Headers) => (headers.get("x-forwarded-for") ?? "").split(",").at(-1)!.trim().replace(/^::ffff:(?=\d+\.)/i, "") || "unknown";

/** One home gets a huge block of the newer addresses, so everything in the block counts as one visitor. */
export function groupOf(address: string): string {
  if (!address.includes(":")) return address;
  const [head, tail] = address.toLowerCase().split("%")[0].split("::"), parts = (s?: string) => (s ? s.split(":") : []);
  const a = parts(head), b = parts(tail), all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return all.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** Counts requests in this server's memory. Good enough for slowing down one eager visitor; the host's firewall covers the rest. */
export function counter(most: number, span: number, room = 5000) {
  const seen = new Map<string, { since: number; times: number }>();
  return (who: string, now: number): boolean => {
    const had = seen.get(who);
    if (!had || now - had.since >= span) {
      if (seen.size >= room) for (const [k, v] of seen) if (now - v.since >= span) seen.delete(k);
      if (seen.size >= room) seen.delete(seen.keys().next().value!);
      seen.set(who, { since: now, times: 1 });
      return true;
    }
    return ++had.times <= most;
  };
}
