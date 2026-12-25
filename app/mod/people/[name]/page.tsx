import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ban, setRole, strike, undo } from "@/app/people-actions";
import { ActForm } from "@/components/act-form";
import { ROLE } from "@/components/mod-panels";
import { When } from "@/components/when";
import { browseOnly } from "@/lib/env";
import { getList } from "@/lib/lists";
import { isAdmin, isStaff, pastNames, person } from "@/lib/people";
import { LADDER, ruleName, RULES } from "@/lib/rules";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Moderate" };
const STATUS = { visible: "", held: "Waiting", removed: "Removed" };

function Undo({ type, id, children }: { type: "strike" | "ban"; id: number; children: string }) {
  return <ActForm act={undo} sure="Undo this?"><input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={id} /><button className="plain">{children}</button></ActForm>;
}

export default async function PersonPage({ params, searchParams }: PageProps<"/mod/people/[name]">) {
  if (browseOnly()) notFound();
  const viewer = await getViewer();
  const { name } = await params;
  if (!isStaff(viewer?.role) || !/^[a-z0-9_]{3,20}$/.test(name)) notFound();
  const [p, before] = await Promise.all([person(name), pastNames(name)]);
  if (!p) notFound();
  const from = String((await searchParams).from ?? "");
  const [kind, id] = from.split(":");
  const list = kind === "list" && /^\d{1,15}$/.test(id ?? "") ? await getList(Number(id)) : null;
  const about = list?.owner === name ? { body: [list.name, list.about].filter(Boolean).join("\n") } : kind === "message" ? p.messages.find((m) => String(m.id) === id) : kind === "review" ? p.reviews.find((r) => String(r.id) === id) : undefined;
  const admin = isAdmin(viewer!.role), boss = viewer!.role === "superadmin";
  const canAct = p.username !== viewer!.username && p.role !== "superadmin" && (p.role === "member" || boss);
  const active = p.bans.find((b) => b.active);
  const next = LADDER[Math.min(p.live_strikes, 3)];

  return (
    <div className="wrap">
      <p><Link className="button quiet small" href="/mod?show=people">All people</Link></p>
      <h1>{p.username}</h1>
      <p className="meta"><Link href={`/user/${p.username}`}>Profile</Link><span>{ROLE[p.role]}</span><span>Joined <When at={p.created_at} /></span>{p.invite && <span>Invite: {p.invite}</span>}<span>{p.live_strikes} {p.live_strikes === 1 ? "strike" : "strikes"} counting now</span></p>
      {before.length > 0 && <p>Used to be called {before.join(", ")}</p>}
      {active && <p><b>Banned {active.ends_at ? <>until <When at={active.ends_at} /></> : "for good"}.</b></p>}
      {p.muted_until && <p><b>Muted until <When at={p.muted_until} />.</b></p>}

      {canAct && (
        <section className="notice part" id="strike">
          <h2 className="small">Give a strike</h2>
          <p>The next one means: <b>{next.toLowerCase()}</b>.</p>
          {about && <blockquote className="review-text">{about.body}</blockquote>}
          <ActForm key={from} act={strike} className="editor">
            <input type="hidden" name="username" value={p.username} />
            {about && <input type="hidden" name="from" value={from} />}
            <label>Which rule?<select name="rule" required defaultValue=""><option value="" disabled>Pick one</option>{RULES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>What happened? They&apos;ll see this.<textarea name="note" rows={2} maxLength={500} required /></label>
            <button className="button">Give strike</button>
          </ActForm>
          {admin && (
            <details>
              <summary>Ban straight away</summary>
              <ActForm act={ban} className="editor" sure={`Ban ${p.username}?`}>
                <input type="hidden" name="username" value={p.username} />
                <label>How long?<select name="days" defaultValue="7"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="forever">For good</option></select></label>
                <label>Why? They&apos;ll see this.<textarea name="reason" rows={2} minLength={3} maxLength={500} required /></label>
                <button className="button">Ban</button>
              </ActForm>
            </details>
          )}
        </section>
      )}
      {boss && canAct && (
        <section className="notice part">
          <h2 className="small">Role</h2>
          <p>Moderators handle reports, strikes and appeals. Admins can also ban straight away, make invites and switch things off.</p>
          <ActForm key={p.role} act={setRole} className="inline-form" sure="Change this person's role?">
            <input type="hidden" name="username" value={p.username} />
            <label>Role<select name="role" defaultValue={p.role}><option value="member">Member</option><option value="moderator">Moderator</option><option value="admin">Admin</option></select></label>
            <button className="button quiet">Change role</button>
          </ActForm>
        </section>
      )}

      <section className="part"><h2 className="small">Strikes and bans</h2>
        {p.strikes.length + p.bans.length === 0 && <p>None.</p>}
        <ul className="plain-list">
          {p.strikes.map((s) => <li key={s.id}><span><b>Strike {s.number}: {ruleName(s.rule)}</b><br />{s.note}<br /><span className="hint">By {s.by}, <When at={s.created_at} />{s.withdrawn && ", withdrawn"}</span></span>{admin && canAct && !s.withdrawn && <Undo type="strike" id={s.id}>Withdraw strike</Undo>}</li>)}
          {p.bans.filter((b) => !b.from_strike).map((b) => <li key={b.id}><span><b>Ban</b><br />{b.reason}<br /><span className="hint">By {b.by ?? "the server"}, <When at={b.starts_at} />{b.lifted ? ", lifted" : b.active ? "" : ", over"}</span></span>{admin && canAct && b.active && <Undo type="ban" id={b.id}>Lift ban</Undo>}</li>)}
        </ul>
      </section>
      {([["message", "Latest messages", p.messages], ["review", "Latest reviews", p.reviews]] as const).map(([key, label, list]) => (
        <section className="part" key={key}><h2 className="small">{label}</h2>
          {!list.length && <p>None.</p>}
          <ul className="plain-list">{list.map((m) => <li key={m.id}><span className="review-text">{m.body}</span><span className="row"><span className="hint">{STATUS[m.status]} <When at={m.created_at} /></span>{canAct && <Link href={`/mod/people/${p.username}?from=${key}:${m.id}#strike`}>Strike for this</Link>}</span></li>)}</ul>
        </section>
      ))}
    </div>
  );
}
