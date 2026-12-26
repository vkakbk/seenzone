import type { Metadata } from "next";
import Link from "next/link";
import { EmailUs } from "@/components/email-us";
import { ISSUES } from "@/lib/contact";

export const metadata: Metadata = { title: "Contact" };

export default function Contact() {
  return (
    <div className="wrap prose">
      <h1>Contact</h1>
      <p>Seenzone is a small, non-commercial project. Some things have a quicker route than writing to us.</p>
      <dl className="rules">
        <div><dt>A review or message that breaks the rules</dt><dd>Press Report next to a review, or the dots next to a chat message. It goes straight to the moderators.</dd></div>
        <div><dt>A strike, ban or removed review</dt><dd>Appeal it from <Link href="/account">your account page</Link>. That works even while you&apos;re banned.</dd></div>
        <div><dt>Something about you, or that shouldn&apos;t be here</dt><dd><Link href="/complaint">Make a complaint</Link>. You don&apos;t need an account, and you&apos;ll get an answer within 7 days.</dd></div>
        <div><dt>Your username, email or data</dt><dd>Change your details, download your data or delete your account from <Link href="/account">your account page</Link>.</dd></div>
        <div><dt>A wrong date, poster or cast member</dt><dd>That information comes from <a href="https://www.themoviedb.org">TMDB</a>, where anyone can correct it. Fixes reach Seenzone by themselves.</dd></div>
        <div><dt>Something on the site is broken</dt><dd><a href={ISSUES}>Report it on GitHub</a>. Everyone can read what you write there, so leave out anything private.</dd></div>
      </dl>
      <h2 className="small">Everything else</h2>
      <p>For questions about your data, or anything private, email us. If it&apos;s about your account, write from the address you signed up with and include your username.</p>
      <EmailUs />
    </div>
  );
}
