import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { reportList } from "@/app/lists-actions";
import { Avatar } from "@/components/avatar";
import { CopyLink } from "@/components/copy-link";
import { Grid } from "@/components/grid";
import { DeleteList, ListForm } from "@/components/list-form";
import { ListRows } from "@/components/list-rows";
import { Report } from "@/components/report";
import { browseOnly } from "@/lib/env";
import { getList } from "@/lib/lists";
import { seenAmong } from "@/lib/seen";
import { getViewer } from "@/lib/supabase";

const load = cache(async (id: string) => (!browseOnly() && /^[1-9]\d{0,15}$/.test(id) ? getList(Number(id)) : null));

export async function generateMetadata({ params }: PageProps<"/list/[id]">): Promise<Metadata> {
  // Lists carry someone's name, like profiles, so search engines are asked to leave them alone.
  return { title: (await load((await params).id))?.name ?? "Not found", robots: { index: false } };
}

export default async function ListPage({ params, searchParams }: PageProps<"/list/[id]">) {
  if (browseOnly()) redirect("/");
  const [{ id }, query, viewer] = await Promise.all([params, searchParams, getViewer()]);
  const l = await load(id);
  if (!l) notFound();
  const cards = l.items.map((i) => ({ ...i, backdrop: null, rating: null }));
  const seen = await seenAmong(cards), done = cards.filter((c) => seen.has(`${c.type}:${c.id}`)).length;
  const editing = l.mine && query.edit === "1" && l.status !== "removed";
  return (
    <div className="wrap">
      <h1>{l.name}</h1>
      <p className="meta"><Link className="by-line" href={`/user/${l.owner}`}><Avatar name={l.owner} colour={l.colour} picture={l.picture} /><b>{l.owner}</b></Link><span>{l.count} {l.count === 1 ? "title" : "titles"}</span>
        {viewer && l.count > 0 && <span>You&apos;ve seen {done}</span>}{l.mine && <span>{l.public ? "Public" : "Only you can see this"}</span>}</p>
      {l.status === "held" && <p><b>{l.mine ? "Only you can see this until a moderator has checked the name and description." : "Waiting for a moderator."}</b></p>}
      {l.status === "removed" && <p><b>A moderator removed this list.</b> {l.mine && <Link href="/account">See why, or appeal</Link>}</p>}
      {l.about && !editing && <p className="review-text">{l.about}</p>}
      {l.mine && l.status !== "removed" && <p className="actions">{editing ? <Link className="button" href={`/list/${l.id}`}>Done</Link> : <><Link className="button quiet" href={`/list/${l.id}?edit=1`}>Edit list</Link>{l.public && l.status === "visible" && <CopyLink path={`/list/${l.id}`} />}</>}</p>}
      {editing ? (
        <div className="stack part">
          <section><h2>Titles</h2><ListRows list={l.id} items={l.items} /></section>
          <section><h2>Name and sharing</h2><ListForm key={`${l.name}${l.public}`} list={{ id: l.id, name: l.name, about: l.about, public: l.public }} /></section>
          <section><h2 className="sr">Delete</h2><DeleteList id={l.id} name={l.name} /></section>
        </div>
      ) : (
        <>
          <div className="part">{cards.length ? <Grid cards={cards} seen={seen} /> : <p>{l.mine ? "Nothing on it yet. Press Edit list to add titles." : "Nothing on it yet."}</p>}</div>
          {l.mine && l.status === "removed" && <DeleteList id={l.id} name={l.name} />}
          {viewer && !l.mine && <div className="part"><Report what={`${l.owner}'s list`} send={reportList.bind(null, l.id)} /></div>}
        </>
      )}
    </div>
  );
}
