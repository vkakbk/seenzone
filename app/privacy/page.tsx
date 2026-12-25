import type { Metadata } from "next";
import Link from "next/link";
import { EmailUs } from "@/components/email-us";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  return (
    <div className="wrap prose">
      <h1>Privacy</h1>
      <p className="hint">Last updated 25 December 2026</p>
      <p>Seenzone has no adverts and no visitor tracking, and we don&apos;t sell your data. You can look around without an account. This page says what we keep when you join, who can see it, and how to have it removed.</p>

      <h2 className="small">What we keep</h2>
      <dl className="rules">
        <div><dt>Your account</dt><dd>Your email address, your username, when you joined, when you confirmed you&apos;re 18 or older, and the invite you used, if any. There&apos;s no password.</dd></div>
        <div><dt>What you&apos;ve seen</dt><dd>The films and episodes you mark, and when you marked them.</dd></div>
        <div><dt>What you write and do</dt><dd>Your reviews, votes and chat messages, the rooms you ask for or enter, the people you block, and the reports and appeals you send.</dd></div>
        <div><dt>Moderation</dt><dd>Any strikes, mutes and bans, with the reason and a copy of what was posted.</dd></div>
        <div><dt>Sign-ins</dt><dd>The internet address and browser used for each sign-in, to keep accounts secure.</dd></div>
        <div><dt>Recent activity</dt><dd>A short record of when you post, vote or report, used to stop spam. Entries over a day old are cleared the next time you do one of those things.</dd></div>
      </dl>

      <h2 className="small">Who can see it</h2>
      <ul className="ladder">
        <li><b>Anyone:</b> your username and your reviews.</li>
        <li><b>Signed-in members:</b> your messages in the rooms.</li>
        <li><b>Moderators:</b> your recent reviews and messages, including held and removed ones, plus your strikes, mutes, bans and appeals. The moderator pages don&apos;t show your email address.</li>
        <li><b>Only you, on the site:</b> your list, how you voted, and who you&apos;ve blocked.</li>
      </ul>
      <p>Whoever runs Seenzone can reach everything in the database. We look only to fix a problem, keep people safe, answer you, or when the law requires it.</p>

      <h2 className="small">Cookies</h2>
      <p>There are two kinds, and neither is for tracking. One keeps you signed in. The other remembers the country you picked, for a year.</p>

      <h2 className="small">Other companies involved</h2>
      <dl className="rules">
        <div><dt>Vercel and Supabase</dt><dd>Vercel hosts the website. Supabase handles accounts, the database and live chat.</dd></div>
        <div><dt>TMDB</dt><dd>Posters and photos load straight from TMDB, so it sees your internet address, as with any picture on the web. What you search for also goes to TMDB, but from our server and without your name.</dd></div>
        <div><dt>YouTube</dt><dd>Nothing loads from YouTube until you press play on a trailer. Then <a href="https://www.youtube.com/t/terms">YouTube&apos;s terms</a> and <a href="https://policies.google.com/privacy">Google&apos;s privacy policy</a> apply.</dd></div>
      </dl>
      <p>Links to streaming services and official sites take you to their own pages, with their own rules.</p>

      <h2 className="small">How long we keep it</h2>
      <p>We keep your account and what you post until you ask us to remove them. If you delete a review, it disappears from the site at once, but a copy stays in the database.</p>
      <p>Moderation decisions, and changes to reviews, messages and accounts, are also kept in a log that nobody can edit, so that moderators can be held to account. It can include usernames and the text of a post. We don&apos;t have an end date for that log yet.</p>

      <h2 className="small">Your choices</h2>
      <p>You can take anything off your list and edit or delete your reviews yourself. There isn&apos;t a button yet for deleting your account, getting a copy of your data, or changing your email or username. <Link href="/contact">Ask us</Link> and we&apos;ll do it by hand.</p>
      <EmailUs />

      <h2 className="small">Age</h2>
      <p>Accounts are for people aged 18 or older. If you think someone younger has one, tell us.</p>

      <h2 className="small">Changes</h2>
      <p>If this page changes, the date at the top changes too.</p>
    </div>
  );
}
