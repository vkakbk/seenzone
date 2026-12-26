import { io } from "next/cache";
import Link from "next/link";
import { answerComplaint, clearProblem, decideAppeal, makeInvite, revokeInvite, setInviteOnly } from "@/app/people-actions";
import { appeals, complaints, findPeople, invites, isAdmin, modLog, overview, problems, type LogRow } from "@/lib/people";
import { ruleName } from "@/lib/rules";
import { kindName } from "@/lib/complaints";
import { ActButton } from "./act-button";
import { ActForm } from "./act-form";
import { CopyLink } from "./copy-link";
import { When } from "./when";

export const ROLE = { member: "Member", moderator: "Moderator", admin: "Admin", superadmin: "Superadmin" };
const personHref = (name: string) => `/mod/people/${name}`;

export async function Overview() {
  const o = await overview();
  const waiting = [["reviews", "Reviews", o.reviews], ["replies", "Replies", o.replies], ["messages", "Messages", o.messages], ["lists", "Lists", o.lists], ["appeals", "Appeals", o.appeals]] as const;
  const week = [["Joined", o.new_members], ["Took part", o.active], ["Reviews", o.reviews_week], ["Messages", o.messages_week]] as const;
  return (
    <>
      <section className="part">
        <h2>Waiting for you</h2>
        {o.reviews + o.messages + o.lists + o.appeals + o.replies === 0 ? <p>Nothing. All clear.</p> : (
          <>
            <ul className="tiles">{waiting.map(([show, label, n]) => <li key={show}><Link href={`/mod?show=${show}`} data-busy={n > 0}><b>{n}</b>{label}</Link></li>)}</ul>
            {o.oldest && <p>The oldest has been waiting since <When at={o.oldest} />.</p>}
          </>
        )}
      </section>
      <section className="part">
        <h2>Rooms</h2>
        <p>{o.rooms_enabled ? `${o.rooms_open} open now, ${o.rooms_gathering} still collecting asks.` : "All rooms are switched off."}</p>
        <p>Of the rooms that ever opened, <b>{o.opened_by_asks}</b> filled up with asks and <b>{o.opened_by_staff}</b> {o.opened_by_staff === 1 ? "was" : "were"} opened by hand. The beta has worked when most fill by themselves.</p>
      </section>
      <section className="part">
        <h2>Last 7 days</h2>
        <dl className="figures">{week.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
        <p>{o.members} {o.members === 1 ? "member" : "members"} in all, {o.bans} banned. Joining is {o.invite_only ? "by invite only" : "open to anyone"}.</p>
      </section>
    </>
  );
}

/** A page of this site it points at, as a link. Anything else stays plain text, because anyone could have typed it. */
const pageOf = (link: string) => /^(?:https?:\/\/[^/\s]+)?(\/(?:review|list|user|room|movie|tv|person)\/[\w?=&/-]+)$/.exec(link)?.[1];

export async function Complaints({ answered }: { answered: boolean }) {
  const items = await complaints(answered);
  await io();
  const now = new Date().getTime();
  return (
    <>
      <p>From anyone, with or without an account. Each has a day or a week to be answered, depending on what it&apos;s about. Your answer shows on a private page that only they have the address of. If they left an email address, you can write to them as well.</p>
      <p><Link className="button quiet small" href={answered ? "/mod?show=complaints" : "/mod?show=complaints&done=1"}>{answered ? "Waiting for an answer" : "Already answered"}</Link></p>
      {!items.length ? <p>{answered ? "None have been answered yet." : "All clear. No complaints are waiting."}</p> : (
        <ul className="queue">
          {items.map((c) => {
            const page = c.link && pageOf(c.link);
            return (
              <li key={c.id} className="notice">
                <p className="meta"><b>{kindName(c.kind)}</b><span>{c.mark}</span><span>Sent <When at={c.created_at} /></span>{!answered && <span className={Date.parse(c.due_at) < now ? "error" : undefined}>{Date.parse(c.due_at) < now ? "Late, was due" : "Answer by"} <When at={c.due_at} /></span>}</p>
                {c.link && <p>About: {page ? <Link href={page}>{c.link}</Link> : <span className="link-text">{c.link}</span>}</p>}
                <p className="review-text">{c.words}</p>
                {(c.name || c.email) && <p>From {c.name}{c.name && c.email && ", "}{c.email && <a href={`mailto:${encodeURIComponent(c.email).replace("%40", "@")}?subject=${encodeURIComponent(`Your complaint ${c.mark}`)}`}>{c.email}</a>}</p>}
                {answered ? <p className="review-text"><b>{c.acted ? "Acted on" : "Left as it is"}, by {c.answered_by}:</b> {c.answer}</p> : (
                  <ActForm act={answerComplaint} className="editor">
                    <input type="hidden" name="id" value={c.id} />
                    <label>Your answer<textarea name="answer" rows={3} required minLength={3} maxLength={2000} /></label>
                    <div className="row"><button className="button" name="acted" value="yes">We acted on it</button><button className="button quiet" name="acted" value="no">Leave things as they are</button></div>
                  </ActForm>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export async function Problems() {
  const items = await problems();
  return (
    <>
      <p>Things that went wrong on the site. The same problem is listed once, with a count. Email addresses and codes are taken out, and nothing says who it happened to.</p>
      {!items.length ? <p><b>All clear.</b> Nothing has gone wrong that hasn&apos;t been ticked off.</p> : (
        <ul className="queue">
          {items.map((p) => (
            <li key={p.id} className="notice">
              <p className="meta"><b>{p.place}</b><span>{p.times === 1 ? "Once" : `${p.times} times`}</span><span>Last <When at={p.last_at} /></span>{p.times > 1 && <span>First <When at={p.first_at} /></span>}</p>
              <p className="review-text">{p.words}</p>
              {p.browser && <p className="hint">Sent by a visitor&apos;s browser, so it could be made up.</p>}
              <ActButton act={clearProblem.bind(null, p.id)}>Tick off</ActButton>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export async function Appeals() {
  const items = await appeals();
  if (!items.length) return <p>No appeals are waiting.</p>;
  return (
    <ul className="queue">
      {items.map((a) => (
        <li key={a.id} className="notice">
          <p className="meta"><Link href={personHref(a.username)}>{a.username}</Link><span>{a.kind === "strike" ? `Strike: ${ruleName(a.rule)}` : a.kind === "ban" ? "Ban" : a.kind === "list" ? "Removed list" : "Removed review"}</span><When at={a.created_at} /></p>
          {a.note && <p><b>{a.judge ?? "A moderator"} said:</b> {a.note}</p>}
          {a.evidence && <blockquote className="review-text">{a.evidence}</blockquote>}
          <p className="review-text"><b>{a.username} says:</b> {a.body}</p>
          {a.can_decide ? (
            <ActForm act={decideAppeal} className="editor">
              <input type="hidden" name="id" value={a.id} />
              <label>Reply to {a.username} (optional)<textarea name="reply" rows={2} maxLength={500} /></label>
              <div className="row"><button className="button" name="answer" value="overturn">Accept and undo it</button><button className="button quiet" name="answer" value="uphold">Turn it down</button></div>
            </ActForm>
          ) : <p className="hint">This was your decision, so another moderator has to look at it.</p>}
        </li>
      ))}
    </ul>
  );
}

export async function People({ query }: { query: string }) {
  const found = await findPeople(query);
  return (
    <>
      <form className="search small-search" role="search"><input type="hidden" name="show" value="people" /><input name="q" aria-label="Username" placeholder="Username" defaultValue={query} maxLength={20} autoCapitalize="none" /><button className="button">Search</button></form>
      {found.length ? (
        <ul className="plain-list">
          {found.map((p) => <li key={p.username}><Link href={personHref(p.username)}>{p.username}</Link><span className="hint">{[p.role !== "member" && ROLE[p.role], p.banned && "Banned", p.strikes > 0 && `${p.strikes} ${p.strikes === 1 ? "strike" : "strikes"}`].filter(Boolean).join(", ") || "Member"}</span></li>)}
        </ul>
      ) : <p>Nobody has a username like that.</p>}
    </>
  );
}

export async function Invites() {
  const [list, o] = await Promise.all([invites(), overview()]);
  return (
    <>
      <p><b>{o.invite_only ? "Only people with an invite can join." : "Anyone can join without an invite."}</b></p>
      <ActForm act={setInviteOnly}><button className={o.invite_only ? "button quiet" : "button"} name="on" value={o.invite_only ? "no" : "yes"}>{o.invite_only ? "Let anyone join" : "Make it invite only"}</button></ActForm>
      <h2 className="small part">New invite</h2>
      <ActForm act={makeInvite} className="inline-form">
        <label>Who&apos;s it for?<input name="note" maxLength={100} placeholder="College friends" /></label>
        <label>How many people?<input name="uses" type="number" min={1} max={500} defaultValue={1} required /></label>
        <button className="button">Make invite</button>
      </ActForm>
      {list.length > 0 && (
        <ul className="plain-list">
          {list.map((i) => (
            <li key={i.id}>
              <span><b>{i.note || "No name"}</b><br /><span className="hint">{i.uses} of {i.max_uses} used{i.works ? <>, until <When at={i.expires_at} /></> : ", no longer works"}</span></span>
              {i.works && <span className="row"><CopyLink path={`/join?invite=${i.code}`} /><ActForm act={revokeInvite} sure="Stop this invite working?"><input type="hidden" name="id" value={i.id} /><button className="plain">Cancel invite</button></ActForm></span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function describe({ target_table: table, action, before, after, person }: LogRow): string {
  const who = person ?? "someone";
  const changed = (key: string) => before?.[key] !== after?.[key];
  switch (table) {
    case "strikes": return action === "insert" ? `gave ${who} strike ${after?.number} (${ruleName(String(after?.rule))})` : `withdrew a strike from ${who}`;
    case "bans": return action === "insert" ? `banned ${who}${after?.ends_at ? "" : " for good"}` : `lifted ${who}'s ban`;
    case "mutes": return `muted ${who}`;
    case "appeals": return `${after?.status === "overturned" ? "accepted" : "turned down"} ${who}'s appeal`;
    case "profiles": return changed("role") ? `changed ${who} from ${before?.role} to ${after?.role}` : `updated ${who}`;
    case "reviews": return changed("status") ? `${after?.status === "removed" ? "removed" : "approved"} ${who}'s review` : changed("votes_frozen_at") ? `settled the votes on ${who}'s review` : `marked ${who}'s review as a spoiler`;
    case "messages": return `${after?.status === "removed" ? "removed" : "approved"} ${who}'s message`;
    case "review_replies": return `${changed("status") && after?.status === "removed" ? "removed" : changed("spoiler") ? "marked as a spoiler" : "approved"} ${who}'s reply to a review`;
    case "nights": return "called off a room night";
    case "lists": return `${after?.status === "removed" ? "removed" : "approved"} ${who}'s list`;
    case "rooms": return changed("status") ? `changed a room from ${before?.status} to ${after?.status}` : changed("slow_seconds") ? `set a room's slow mode to ${after?.slow_seconds} seconds` : "updated a room";
    case "invites": return action === "insert" ? `made an invite${after?.note ? ` for ${after.note}` : ""}` : "cancelled an invite";
    case "featured_titles": return action === "insert" ? "put a title on the home page" : "took a title off the home page";
    case "moderation_settings": return changed("invite_only") ? `made joining ${after?.invite_only ? "invite only" : "open to anyone"}` : changed("rooms_enabled") ? `turned all rooms ${after?.rooms_enabled ? "on" : "off"}` : "changed the settings";
    default: return `${action} ${table}`;
  }
}

export async function Log({ before }: { before: number | null }) {
  const rows = await modLog(before);
  return (
    <>
      <p>Everything staff have done. Nobody can edit or delete this.</p>
      {rows.length ? <ul className="plain-list">{rows.map((r) => <li key={r.id}><span><b>{r.actor}</b> {describe(r)}</span><span className="hint"><When at={r.at} /></span></li>)}</ul> : <p>{before ? "That's the start of the log." : "Nothing yet."}</p>}
      {rows.length === 50 && <p><Link className="button quiet" href={`/mod?show=log&before=${rows[49].id}`}>Older</Link></p>}
    </>
  );
}

export const tabsFor = (role: string) => [["", "Overview"], ["reviews", "Reviews"], ["replies", "Replies"], ["messages", "Messages"], ["lists", "Lists"], ["appeals", "Appeals"], ["people", "People"], ["rooms", "Rooms"],
  ...(isAdmin(role) ? [["complaints", "Complaints"], ["invites", "Invites"], ["problems", "Problems"]] : []), ["removed", "Removed reviews"], ["log", "Log"]];
