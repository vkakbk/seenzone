import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CopyLink } from "@/components/copy-link";
import { When } from "@/components/when";
import { type Complaint, isCode, kindName, markOf } from "@/lib/complaints";
import { browseOnly } from "@/lib/env";
import { adminClient } from "@/lib/supabase";

// Whoever has the address can read it, so it's kept out of search engines and isn't passed on to other sites.
export const metadata: Metadata = { title: "Your complaint", robots: { index: false }, referrer: "no-referrer" };

export default async function OneComplaint({ params }: PageProps<"/complaint/[code]">) {
  const { code } = await params;
  if (browseOnly() || !isCode(code)) notFound();
  const { data, error } = await adminClient().rpc("complaint_status", { p_code: code });
  if (error) throw error;
  const c = (data as Complaint[])[0];
  if (!c) notFound();
  return (
    <div className="wrap prose">
      <h1>{c.answer ? "We've answered your complaint" : "We have your complaint"}</h1>
      <p>Its number is <b>{markOf(code)}</b>, and it reached us on <When at={c.created_at} />.</p>
      {c.answer ? (
        <div className="notice"><p><b>{c.acted ? "We acted on it." : "We left things as they are."}</b> <When at={c.answered_at!} /></p><p className="review-text">{c.answer}</p></div>
      ) : (
        <div className="notice"><p><b>You&apos;ll have an answer by <When at={c.due_at} />.</b> It will be on this page. Save the address, because it&apos;s the only way back here.</p><CopyLink path={`/complaint/${code}`} /></div>
      )}
      <h2 className="small">What you sent</h2>
      <p><b>{kindName(c.kind)}</b></p>
      {c.link && <p className="link-text">{c.link}</p>}
      <p className="review-text">{c.words}</p>
      <p className="hint">Keep this address to yourself: anyone who has it can read this page. It&apos;s deleted a year after we answer.</p>
    </div>
  );
}
