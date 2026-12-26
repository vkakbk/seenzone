import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { loadReplies } from "@/app/reply-actions";
import { Icon } from "@/components/icon";
import { Poster } from "@/components/poster";
import { ReviewItem } from "@/components/reviews";
import { browseOnly } from "@/lib/env";
import { oneReview } from "@/lib/reviews";
import { share, tall } from "@/lib/share";
import { getViewer } from "@/lib/supabase";

const load = cache(async (id: string) => (browseOnly() || !/^[1-9]\d{0,14}$/.test(id) ? null : oneReview(Number(id))));
const titleOf = (r: { title: string; season: number | null }) => `${r.title}${r.season === null ? "" : `, season ${r.season}`}`;

export async function generateMetadata({ params }: PageProps<"/review/[id]">): Promise<Metadata> {
  const r = await load((await params).id);
  // The words stay out of the preview: they could give the story away.
  return r ? share(`${r.username} on ${titleOf(r)}`, `Read the review, and reply to it.`, tall(r.poster)) : { title: "Not found" };
}

/** One review and everything said under it. */
export default async function ReviewPage({ params }: PageProps<"/review/[id]">) {
  const r = await load((await params).id);
  if (!r) notFound();
  const [viewer, replies] = await Promise.all([getViewer(), loadReplies(r.id)]);
  const back = `/${r.type}/${r.tmdb_id}${r.season === null ? "" : `?season=${r.season}`}`;
  return (
    <div className="wrap one-review">
      <p><Link className="button quiet small back" href={`${back}#reviews`}><Icon name="left" size={18} />All reviews</Link></p>
      <header><Link href={back} tabIndex={-1} aria-hidden="true"><Poster path={r.poster} name={r.title} size={342} /></Link><h1>{r.username} on <Link href={back}>{titleOf(r)}</Link></h1></header>
      <ul className="review-list"><ReviewItem r={r} viewer={!!viewer} signIn={viewer ? null : `/signin?next=/review/${r.id}`} first={replies.list ?? []} /></ul>
    </div>
  );
}
