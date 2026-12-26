import type { Metadata } from "next";
import Link from "next/link";
import { ComplaintForm } from "@/components/complaint-form";
import { ComplaintsContact } from "@/components/complaints-contact";
import { browseOnly } from "@/lib/env";

export const metadata: Metadata = { title: "Make a complaint", description: "Something on Seenzone about you, or that shouldn't be here. You don't need an account." };

export default async function ComplaintPage({ searchParams }: PageProps<"/complaint">) {
  const about = String((await searchParams).about ?? "").slice(0, 300);
  return (
    <div className="wrap prose">
      <h1>Make a complaint</h1>
      <p>For something on Seenzone that&apos;s about you, uses your work, breaks the law or shouldn&apos;t be here. You don&apos;t need an account.</p>
      <p>We answer within 7 days, and within 24 hours if it&apos;s about something private, a threat, someone pretending to be you, or someone under 18.</p>
      <p>Already a member? The Report button next to a review or message is quicker, and you can appeal a decision about you from <Link href="/account">your account page</Link>.</p>
      {browseOnly() ? <p className="notice">This is a preview, so complaints can&apos;t be sent from here.</p> : <ComplaintForm about={about} />}
      <h2 className="small">Who reads it</h2>
      <ComplaintsContact />
      <p>Only the people who run Seenzone can see what you send. See <Link href="/privacy">what we keep</Link>.</p>
    </div>
  );
}
