import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Decision } from "@/app/review-actions";
import { Decisions } from "@/components/decisions";
import { browseOnly } from "@/lib/env";
import { modQueue, type QueueItem } from "@/lib/reviews";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Moderate" };

const REASON: Record<string, string> = { spoiler: "Unhidden spoiler", abuse: "Abuse or hate", spam: "Spam or link", other: "Something else" };

function Item({ q }: { q: QueueItem }) {
  const text: { action: Decision; label: string; main?: boolean }[] = q.status === "removed"
    ? [{ action: "approve", label: "Restore" }]
    : [{ action: "approve", label: q.status === "held" ? "Approve" : "Keep it up", main: true }, ...(q.spoiler ? [] : [{ action: "spoiler" as const, label: "Mark as spoiler" }]), { action: "remove", label: "Remove" }];
  const path = `/${q.media_type}/${q.tmdb_id}${q.season_number === null ? "" : `?season=${q.season_number}`}`;
  return (
    <li className="notice">
      <p className="meta"><b>{q.author}</b><Link href={path}>{q.title}{q.season_number === null ? "" : `, season ${q.season_number}`}</Link>{q.spoiler && <span>Marked as spoiler</span>}{q.deleted && <span>Deleted by its author</span>}</p>
      <p className="review-text">{q.body}</p>
      {q.status === "held" && <p><b>Held by the filter:</b> {q.hold_reason}</p>}
      {q.reports.length > 0 && <><p><b>Reported {q.reports.length === 1 ? "once" : `${q.reports.length} times`}</b></p><ul>{q.reports.map((r, i) => <li key={i}>{REASON[r.reason] ?? r.reason}{r.details && `: ${r.details}`}</li>)}</ul></>}
      {(q.status !== "visible" || q.reports.length > 0) && <Decisions id={q.id} choices={text} />}
      {q.frozen_at && (
        <>
          <p><b>Unusual voting:</b> {q.spike_votes} {q.spike_direction === 1 ? "upvotes" : "downvotes"} in a short time, {q.spike_young} from accounts under a week old. The score is hidden until you decide.</p>
          <Decisions id={q.id} choices={[{ action: "void_votes", label: "Throw those votes out", main: true }, { action: "keep_votes", label: "They're genuine" }]} />
        </>
      )}
    </li>
  );
}

export default async function ModPage({ searchParams }: PageProps<"/mod">) {
  if (browseOnly()) notFound();
  const removed = (await searchParams).show === "removed";
  const viewer = await getViewer();
  if (!viewer || viewer.role === "member") notFound();
  const items = await modQueue(removed);
  return (
    <div className="wrap">
      <h1>Moderate</h1>
      <nav className="seasons" aria-label="Lists">
        <Link href="/mod" aria-current={removed ? undefined : "page"}>Needs a look</Link>
        <Link href="/mod?show=removed" aria-current={removed ? "page" : undefined}>Removed</Link>
      </nav>
      {items.length ? <ul className="queue">{items.map((q) => <Item key={q.id} q={q} />)}</ul> : <p>{removed ? "Nothing has been removed." : "All clear. Nothing needs a look."}</p>}
    </div>
  );
}
