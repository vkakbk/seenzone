import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { judgeList } from "@/app/lists-actions";
import { judgeReply } from "@/app/reply-actions";
import type { Decision } from "@/app/review-actions";
import { ActButton } from "@/components/act-button";
import { Decisions } from "@/components/decisions";
import { MessageDecisions } from "@/components/message-decisions";
import { Appeals, Complaints, Invites, Log, Overview, People, Problems, tabsFor } from "@/components/mod-panels";
import { MainSwitch, RoomControls } from "@/components/room-controls";
import { When } from "@/components/when";
import { browseOnly } from "@/lib/env";
import { modLists } from "@/lib/lists";
import { placeName } from "@/lib/place";
import { isAdmin } from "@/lib/people";
import { modQueue, modReplies, type QueueItem } from "@/lib/reviews";
import { modMessages, modRooms } from "@/lib/rooms";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Moderate" };

const REASON: Record<string, string> = { spoiler: "Unhidden spoiler", abuse: "Abuse or hate", spam: "Spam or link", other: "Something else" };

function Reported({ list }: { list: QueueItem["reports"] }) {
  if (!list.length) return null;
  return <><p><b>Reported {list.length === 1 ? "once" : `${list.length} times`}</b></p><ul>{list.map((r, i) => <li key={i}>{REASON[r.reason] ?? r.reason}{r.details && `: ${r.details}`}</li>)}</ul></>;
}

function Item({ q }: { q: QueueItem }) {
  const text: { action: Decision; label: string; main?: boolean }[] = q.status === "removed"
    ? [{ action: "approve", label: "Restore" }]
    : [{ action: "approve", label: q.status === "held" ? "Approve" : "Keep it up", main: true }, ...(q.spoiler ? [] : [{ action: "spoiler" as const, label: "Mark as spoiler" }]), { action: "remove", label: "Remove" }];
  const path = `/${q.media_type}/${q.tmdb_id}${q.season_number === null ? "" : `?season=${q.season_number}`}`;
  return (
    <li className="notice">
      <p className="meta"><Link href={`/mod/people/${q.author}?from=review:${q.id}`}>{q.author}</Link><Link href={path}>{q.title}{q.season_number === null ? "" : `, season ${q.season_number}`}</Link>{q.spoiler && <span>Marked as spoiler</span>}{q.deleted && <span>Deleted by its author</span>}</p>
      <p className="review-text">{q.body}</p>
      {q.status === "held" && <p><b>Held by the filter:</b> {q.hold_reason}</p>}
      <Reported list={q.reports} />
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

async function Messages() {
  const items = await modMessages();
  if (!items.length) return <p>All clear. No messages need a look.</p>;
  return (
    <ul className="queue">
      {items.map((m) => (
        <li key={m.id} className="notice">
          <p className="meta"><Link href={`/mod/people/${m.author}?from=message:${m.id}`}>{m.author}</Link><Link href={`/room/${m.room_id}`}>{placeName(m)}</Link><When at={m.created_at} /></p>
          <p className="review-text">{m.body}</p>
          {m.status === "held" && <p><b>Held by the filter:</b> {m.hold_reason}</p>}
          {m.reasons.length > 0 && <p><b>Reported:</b> {m.reasons.map((r) => REASON[r] ?? r).join(", ")}</p>}
          <MessageDecisions id={m.id} held={m.status === "held"} />
        </li>
      ))}
    </ul>
  );
}

async function Replies() {
  const items = await modReplies();
  if (!items.length) return <p>All clear. No replies need a look.</p>;
  return (
    <ul className="queue">
      {items.map((r) => (
        <li key={r.id} className="notice">
          <p className="meta"><Link href={`/mod/people/${r.author}?from=reply:${r.id}`}>{r.author}</Link><Link href={`/review/${r.review_id}`}>On a review of {r.title}{r.season_number === null ? "" : `, season ${r.season_number}`}</Link>{r.spoiler && <span>Marked as spoiler</span>}<When at={r.created_at} /></p>
          <p className="review-text">{r.body}</p>
          {r.status === "held" && <p><b>Held by the filter:</b> {r.hold_reason}</p>}
          <Reported list={r.reports} />
          <div className="row"><ActButton className="button" act={judgeReply.bind(null, r.id, "approve")}>{r.status === "held" ? "Approve" : "Keep it up"}</ActButton>{!r.spoiler && <ActButton act={judgeReply.bind(null, r.id, "spoiler")}>Mark as spoiler</ActButton>}<ActButton act={judgeReply.bind(null, r.id, "remove")}>Remove</ActButton></div>
        </li>
      ))}
    </ul>
  );
}

async function Lists() {
  const items = await modLists();
  if (!items.length) return <p>All clear. No lists need a look.</p>;
  return (
    <ul className="queue">
      {items.map((l) => (
        <li key={l.id} className="notice">
          <p className="meta"><Link href={`/mod/people/${l.author}?from=list:${l.id}`}>{l.author}</Link><Link href={`/list/${l.id}`}>{l.name}</Link></p>
          {l.about && <p className="review-text">{l.about}</p>}
          {l.titles && <p className="hint">On it: {l.titles}</p>}
          {l.status === "held" && <p><b>Held by the filter:</b> {l.hold_reason}</p>}
          <Reported list={l.reports} />
          <div className="row"><ActButton className="button" act={judgeList.bind(null, l.id, false)}>{l.status === "held" ? "Approve" : "Keep it up"}</ActButton><ActButton act={judgeList.bind(null, l.id, true)}>Remove</ActButton></div>
        </li>
      ))}
    </ul>
  );
}

const STATE = { gathering: "Not open yet", open: "Open", quiet: "Quiet", locked: "Locked", closed: "Closed" };

async function Rooms({ canSwitch }: { canSwitch: boolean }) {
  const rows = await modRooms();
  const on = rows[0]?.rooms_enabled ?? true;
  const rooms = rows.filter((r) => r.id !== null);
  return (
    <>
      <p><b>{on ? "Chat rooms are on." : "All chat rooms are switched off."}</b></p>
      {canSwitch && <p><MainSwitch on={on} /></p>}
      {rooms.length ? (
        <ul className="queue">
          {rooms.map((r) => (
            <li key={r.id} className="notice">
              <p className="meta"><Link href={`/room/${r.id}`}>{placeName(r)}</Link><span>{STATE[r.state]}</span></p>
              <RoomControls id={r.id!} state={r.state} slow={r.slow_seconds} />
            </li>
          ))}
        </ul>
      ) : <p>No rooms have opened yet.</p>}
    </>
  );
}

export default async function ModPage({ searchParams }: PageProps<"/mod">) {
  if (browseOnly()) notFound();
  const query = await searchParams;
  const show = String(query.show ?? "");
  const removed = show === "removed";
  const viewer = await getViewer();
  if (!viewer || viewer.role === "member") notFound();
  const reviews = removed || show === "reviews";
  const items = reviews ? await modQueue(removed) : [];
  return (
    <div className="wrap">
      <h1>Moderate</h1>
      <nav className="seasons" aria-label="Lists">
        {tabsFor(viewer.role).map(([key, label]) => (
          <Link key={key} href={key ? `/mod?show=${key}` : "/mod"} aria-current={show === key ? "page" : undefined}>{label}</Link>
        ))}
      </nav>
      {show === "messages" ? <Messages /> : show === "replies" ? <Replies /> : show === "lists" ? <Lists /> : show === "appeals" ? <Appeals /> : show === "people" ? <People query={String(query.q ?? "").slice(0, 20)} />
        : show === "log" ? <Log before={Number(query.before) || null} /> : show === "invites" && isAdmin(viewer.role) ? <Invites /> : show === "problems" && isAdmin(viewer.role) ? <Problems /> : show === "complaints" && isAdmin(viewer.role) ? <Complaints answered={query.done === "1"} /> : !reviews && show !== "rooms" ? <Overview />
        : show === "rooms" ? <Rooms canSwitch={viewer.role !== "moderator"} />
        : items.length ? <ul className="queue">{items.map((q) => <Item key={q.id} q={q} />)}</ul> : <p>{removed ? "Nothing has been removed." : "All clear. Nothing needs a look."}</p>}
    </div>
  );
}
