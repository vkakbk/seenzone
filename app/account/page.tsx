import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { appeal } from "@/app/people-actions";
import { ActForm } from "@/components/act-form";
import { DeleteForm, EmailForm, UsernameForm } from "@/components/account-forms";
import { ProfileForm } from "@/components/profile-form";
import { ReadNotices } from "@/components/read-notices";
import { When } from "@/components/when";
import { browseOnly } from "@/lib/env";
import { myAccount, notices, standing, type Penalty } from "@/lib/people";
import { LADDER, ruleName } from "@/lib/rules";
import { profile } from "@/lib/profiles";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Your account" };

const ANSWER = { open: "Your appeal is waiting for a moderator.", upheld: "Appeal turned down.", overturned: "Appeal accepted. This has been undone." };

function Item({ p }: { p: Penalty }) {
  const title = p.kind === "strike" ? `Strike ${p.number}: ${ruleName(p.rule)}` : p.kind === "ban" ? "Ban" : `${p.kind === "list" ? "List" : "Review"} removed: ${p.note}`;
  const result = p.kind === "strike" ? LADDER[Math.min(p.number! - 1, 3)] : p.kind === "ban" && !p.ends_at ? "Banned for good" : null;
  return (
    <li className="notice">
      <h3>{title}</h3>
      <p className="meta"><When at={p.created_at} />{result && <span>{result}</span>}{p.ends_at && <span>{p.undone ? "Lifted early" : <>Until <When at={p.ends_at} /></>}</span>}{p.undone && <span>Undone</span>}{p.over && !p.undone && <span>No longer counts</span>}</p>
      {p.kind !== "review" && p.kind !== "list" && <p className="review-text">{p.note}</p>}
      {p.evidence && <blockquote className="review-text">{p.evidence}</blockquote>}
      {p.appeal && <p><b>{ANSWER[p.appeal]}</b></p>}
      {p.reply && <p className="review-text">{p.reply}</p>}
      {!p.appeal && !p.undone && !p.over && (
        <details>
          <summary>Appeal this</summary>
          <ActForm act={appeal} className="editor">
            <input type="hidden" name="type" value={p.kind} /><input type="hidden" name="id" value={p.id} />
            <label><b>Why was this wrong?</b><textarea name="body" rows={4} maxLength={1000} required /></label>
            <p className="hint">You get one appeal for each decision.</p>
            <button className="button">Send appeal</button>
          </ActForm>
        </details>
      )}
    </li>
  );
}

export default async function AccountPage() {
  if (browseOnly()) redirect("/");
  const viewer = await getViewer();
  if (!viewer) redirect("/signin?next=/account");
  const [now, list, account, me] = await Promise.all([notices(), standing(), myAccount(), profile(viewer.username)]);
  return (
    <div className="wrap">
      <h1>{viewer.username}</h1>
      {now!.unread > 0 && <ReadNotices />}
      <p>{now!.banned ? "You're banned right now. You can look around and appeal, but not join in." : list.some((p) => !p.undone && !p.over) ? "You can still join in." : "You're in good standing. No strikes, no bans."}</p>
      <p><Link className="button quiet small" href="/rules">Read the rules</Link></p>
      {list.length > 0 && <ul className="queue">{list.map((p) => <Item key={`${p.kind}-${p.id}`} p={p} />)}</ul>}
      <section className="part" id="profile">
        <h2 className="small">Profile</h2>
        <p><Link className="button quiet" href={`/user/${viewer.username}`}>See your profile</Link></p>
        {me && <ProfileForm me={me} />}
      </section>
      <section className="part">
        <h2 className="small">Username</h2>
        <UsernameForm key={viewer.username} username={viewer.username} from={account.rename_from} />
      </section>
      <section className="part">
        <h2 className="small">Email</h2>
        <p>You sign in with <b className="link-text">{viewer.email}</b>. Nobody else on Seenzone can see it.</p>
        <EmailForm pending={account.new_email} />
      </section>
      <section className="part">
        <h2 className="small">Your data</h2>
        <p>Been using Letterboxd or IMDb? Bring your films and ratings with you.</p>
        <p><Link className="button quiet" href="/import">Bring in your history</Link></p>
        <p>Get a copy of everything Seenzone has about you: your list, ratings, reviews, messages and more. It downloads as a text file.</p>
        <p><a className="button quiet" href="/account/data" download>Download my data</a></p>
      </section>
      <section className="part">
        <h2 className="small">Leaving</h2>
        <DeleteForm username={viewer.username} />
      </section>
    </div>
  );
}
