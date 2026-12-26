import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { answerListInvite, reportList } from "@/app/lists-actions";
import { ActButton } from "@/components/act-button";
import { Avatar } from "@/components/avatar";
import { CopyLink } from "@/components/copy-link";
import { Grid } from "@/components/grid";
import { DeleteList, ListForm } from "@/components/list-form";
import { ListPeople } from "@/components/list-people";
import { ListRows } from "@/components/list-rows";
import { Report } from "@/components/report";
import { browseOnly } from "@/lib/env";
import { myPeople } from "@/lib/follows";
import { getList } from "@/lib/lists";
import { seenAmong } from "@/lib/seen";
import { share, tall } from "@/lib/share";
import { getViewer } from "@/lib/supabase";

const load = cache(async (id: string) => (!browseOnly() && /^[1-9]\d{0,15}$/.test(id) ? getList(Number(id)) : null));

export async function generateMetadata({ params }: PageProps<"/list/[id]">): Promise<Metadata> {
  // Lists carry someone's name, like profiles, so search engines are asked to leave them alone.
  const l = await load((await params).id);
  return { ...(l ? share(l.name, l.about || `A list by ${l.owner}, with ${l.items.length} ${l.items.length === 1 ? "title" : "titles"}.`, tall(l.items.find((i) => i.poster)?.poster)) : { title: "Not found" }), robots: { index: false } };
}

export default async function ListPage({ params, searchParams }: PageProps<"/list/[id]">) {
  if (browseOnly()) redirect("/");
  const [{ id }, query, viewer] = await Promise.all([params, searchParams, getViewer()]);
  const l = await load(id);
  if (!l) notFound();
  const cards = l.items.map((i) => ({ ...i, backdrop: null, rating: null }));
  const seen = await seenAmong(cards), done = cards.filter((c) => seen.has(`${c.type}:${c.id}`)).length;
  const member = l.role === "member", editing = (l.mine || member) && query.edit === "1" && l.status !== "removed";
  const joined = l.people.filter((p) => p.joined);
  const friends = editing && l.mine ? await Promise.all([myPeople(false), myPeople(true)]).then(([a, b]) => a.map((p) => p.username).filter((n) => b.some((p) => p.username === n)).sort()) : [];
  return (
    <div className="wrap">
      <h1>{l.name}</h1>
      <p className="meta"><Link className="by-line" href={`/user/${l.owner}`}><Avatar name={l.owner} colour={l.colour} picture={l.picture} /><b>{l.owner}</b></Link>{joined.length > 0 && <span>with {joined.map((p, i) => <span key={p.username}>{i > 0 && ", "}<Link href={`/user/${p.username}`}>{p.username}</Link></span>)}</span>}<span>{l.count} {l.count === 1 ? "title" : "titles"}</span>
        {viewer && l.count > 0 && <span>You&apos;ve seen {done}</span>}{l.mine && <span>{l.public ? "Public" : l.people.length ? "Only the people on it can see this" : "Only you can see this"}</span>}</p>
      {l.status === "held" && <p><b>{l.mine ? "Only you can see this until a moderator has checked the name and description." : "Waiting for a moderator."}</b></p>}
      {l.status === "removed" && <p><b>A moderator removed this list.</b> {l.mine && <Link href="/account">See why, or appeal</Link>}</p>}
      {l.role === "invited" && (
        <section className="notice part" aria-labelledby="invited">
          <h2 id="invited" className="small">{l.owner} invited you to add to this list</h2>
          <p>You&apos;ll be able to add, move and take off titles. Your name shows on the list{l.public ? ", and anyone can see it" : " to the people on it, and to anyone if it's made public"}.</p>
          <div className="row"><ActButton className="button" act={answerListInvite.bind(null, l.id, true)}>Join the list</ActButton><ActButton act={answerListInvite.bind(null, l.id, false)}>No thanks</ActButton></div>
        </section>
      )}
      {l.about && !editing && <p className="review-text">{l.about}</p>}
      {l.mine && l.status !== "removed" && <p className="actions">{editing ? <Link className="button" href={`/list/${l.id}`}>Done</Link> : <><Link className="button quiet" href={`/list/${l.id}?edit=1`}>Edit list</Link>{l.public && l.status === "visible" && <CopyLink path={`/list/${l.id}`} />}</>}</p>}
      {member && <p className="actions">{editing ? <Link className="button" href={`/list/${l.id}`}>Done</Link> : <><Link className="button" href={`/list/${l.id}?edit=1`}>Add titles</Link>{l.public && <CopyLink path={`/list/${l.id}`} />}<ActButton act={answerListInvite.bind(null, l.id, false)} sure={`Leave "${l.name}"? What you added stays on it.`}>Leave list</ActButton></>}</p>}
      {editing ? (
        <div className="stack part">
          <section><h2>Titles</h2><ListRows list={l.id} items={l.items} /></section>
          {l.mine && <section><h2>People</h2><ListPeople list={l.id} people={l.people} friends={friends} waiting={l.status !== "visible"} /></section>}
          {l.mine && <section><h2>Name and sharing</h2><ListForm key={`${l.name}${l.public}`} list={{ id: l.id, name: l.name, about: l.about, public: l.public }} shared={l.people.length > 0} /></section>}
          {l.mine && <section><h2 className="sr">Delete</h2><DeleteList id={l.id} name={l.name} /></section>}
        </div>
      ) : (
        <>
          <div className="part">{cards.length ? <Grid cards={cards} seen={seen} /> : <p>{l.mine ? "Nothing on it yet. Press Edit list to add titles." : member ? "Nothing on it yet. Press Add titles to start." : "Nothing on it yet."}</p>}</div>
          {l.mine && l.status === "removed" && <DeleteList id={l.id} name={l.name} />}
          {viewer && !l.mine && <div className="part"><Report what={`${l.owner}'s list`} send={reportList.bind(null, l.id)} /></div>}
        </>
      )}
    </div>
  );
}
