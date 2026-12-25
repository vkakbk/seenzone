import Link from "next/link";
import type { Tally } from "@/lib/year";

/** How many of each, as bars across, with the number written beside every one. */
export function Bars({ rows, href }: { rows: (Tally & { key?: string })[]; href?: (key: string) => string }) {
  const most = Math.max(...rows.map((r) => r.count));
  return (
    <ol className="bars">
      {rows.map((r) => (
        <li key={r.key ?? r.name}>
          {href && r.key ? <Link href={href(r.key)} prefetch={false}>{r.name}</Link> : <span>{r.name}</span>}
          <span className="track" aria-hidden="true">{r.count > 0 && <span style={{ width: `${(r.count / most) * 100}%` }} />}</span>
          <b>{r.count.toLocaleString("en")}</b>
        </li>
      ))}
    </ol>
  );
}
