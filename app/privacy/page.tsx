import type { Metadata } from "next";
import Link from "next/link";
import { EmailUs } from "@/components/email-us";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  return (
    <div className="wrap prose">
      <h1>Privacy</h1>
      <p className="hint">Last updated 26 December 2026</p>
      <p>Seenzone has no adverts and no visitor tracking, and we don&apos;t sell your data. You can look around without an account. This page says what we keep when you join, who can see it, and how to have it removed.</p>

      <h2 className="small">What we keep</h2>
      <dl className="rules">
        <div><dt>Your account</dt><dd>Your email address, your username, when you joined, when you confirmed you&apos;re 18 or older, and the invite you used, if any. There&apos;s no password.</dd></div>
        <div><dt>What you&apos;ve seen</dt><dd>The films and episodes you mark, when you marked them, the days you watched them, any star ratings you give, your favourites, what you want to watch, shows you&apos;ve stopped, and suggestions you&apos;ve turned down. If you bring in a file from another site, your browser reads it. We get only the titles, years, ratings and dates, and look the titles up on TMDB without your name.</dd></div>
        <div><dt>What you write and do</dt><dd>Your reviews, votes, replies to other people&apos;s reviews, chat messages, reactions and poll votes, your lists, the people, actors and directors you follow, who you pick films or compare taste with, the rooms you ask for or enter, the room nights you plan or say yes to, the people you block, and the reports and appeals you send.</dd></div>
        <div><dt>Notifications</dt><dd>When someone replies to you or mentions you, follows you, asks to pick together, plans a night for a room you asked for, or a moderator decides on something you made, we note it and whether you&apos;ve looked at it.</dd></div>
        <div><dt>Moderation</dt><dd>Any strikes, mutes and bans, with the reason and a copy of what was posted.</dd></div>
        <div><dt>Complaints</dt><dd>What you write, and your name and email address if you give them. Only the people who run Seenzone can see that. The answer is on a page with a private address, and anyone who has the address can read it.</dd></div>
        <div><dt>Sign-ins</dt><dd>The internet address and browser used for each sign-in, to keep accounts secure.</dd></div>
        <div><dt>Being in a room</dt><dd>While you have a room open we note that you&apos;re there, so we can show how many people are. The note is cleared after about ten minutes, the next time anyone opens a room. While you type, the others see that someone is typing, but not who or what. We also note the last message you read in each room and when, so it can open where you left off. Nobody else can see that. If you join in when a room watches something together, your messages show how far into it you were, and who started it is shown by name.</dd></div>
        <div><dt>Recent activity</dt><dd>A short record of when you post, vote or report, used to stop spam. Entries over a day old are cleared the next time you do one of those things.</dd></div>
        <div><dt>Too many tries</dt><dd>When you ask for a sign-in code or try one, we count it against a fingerprint of your internet address and one of your email address. That stops anyone guessing codes or flooding your inbox. We can&apos;t read either address from its fingerprint, and the counts are cleared after about two days.</dd></div>
        <div><dt>When something breaks</dt><dd>We note which page failed and what the error said, with email addresses, internet addresses and codes taken out. It doesn&apos;t say who it happened to. If it stops happening, the note is cleared 30 days later.</dd></div>
      </dl>

      <h2 className="small">Who can see it</h2>
      <ul className="ladder">
        <li><b>Anyone:</b> your profile page, with your username, colour or picture, when you joined, your favourites, your reviews with the star rating you gave and the replies under them, and any lists you make public. If you turn it on in your account, also what you&apos;ve seen and all your ratings. That&apos;s off unless you choose it.</li>
        <li><b>Signed-in members:</b> your messages in the rooms. Reactions and poll votes show as numbers, not names, and so do how many people are in a room and how many are coming to a room night. When a room goes quiet, its best-liked messages also show on the film or season&apos;s page, still only to members. You can take yours off there.</li>
        <li><b>People who follow you:</b> your new reviews, favourites and public lists, gathered on their Following page. Nothing that isn&apos;t already on your profile.</li>
        <li><b>A friend you agree to pick with:</b> the titles that are on both your want lists, and nothing else from yours. You both have to say yes, and either of you can stop it.</li>
        <li><b>A friend you agree to compare taste with:</b> how you rated the titles you&apos;ve both rated, and how many that is. You both have to say yes, and either of you can stop it.</li>
        <li><b>People on a shared list:</b> its name and titles, who&apos;s on it, and who added what. If the list is public, anyone can see the names of the people on it, but not who added what. You&apos;re only on a list if you say yes, and you can leave whenever you like.</li>
        <li><b>Moderators:</b> your recent reviews, replies and messages, public and shared lists that are reported or held, including held and removed ones, plus your strikes, mutes, bans and appeals. If you edit or delete a message somebody has reported, they can still see what it said until they&apos;ve decided. The moderator pages don&apos;t show your email address.</li>
        <li><b>Only you, on the site:</b> your notifications, what you want to watch, shows you&apos;ve stopped, your suggestions, how you voted, private lists you haven&apos;t invited anyone to, your year in review, who you follow (actors and directors too), who follows you, and who you&apos;ve blocked. When you follow someone, they&apos;re told it&apos;s you.</li>
      </ul>
      <p>Whoever runs Seenzone can reach everything in the database. We look only to fix a problem, keep people safe, answer you, or when the law requires it.</p>

      <h2 className="small">Cookies</h2>
      <p>None of them are for tracking. One keeps you signed in. The others remember the country and streaming services you picked, for a year, and only in that browser. If you pick the light look, your browser remembers that by itself and doesn&apos;t send it to us.</p>

      <h2 className="small">Other companies involved</h2>
      <dl className="rules">
        <div><dt>Vercel and Supabase</dt><dd>Vercel hosts the website. Supabase handles accounts, the database and live chat.</dd></div>
        <div><dt>TMDB</dt><dd>Posters and photos load straight from TMDB, so it sees your internet address, as with any picture on the web. What you type in the search box also goes to TMDB, but from our server and without your name.</dd></div>
        <div><dt>YouTube</dt><dd>Nothing loads from YouTube until you press play on a trailer. Then <a href="https://www.youtube.com/t/terms">YouTube&apos;s terms</a> and <a href="https://policies.google.com/privacy">Google&apos;s privacy policy</a> apply.</dd></div>
      </dl>
      <p>Links to streaming services and official sites take you to their own pages, with their own rules.</p>

      <h2 className="small">How long we keep it</h2>
      <p>We keep your account and what you post until you delete them. If you delete a single review, it disappears from the site at once, but a copy stays in the database until you delete your account. A room message you delete goes for good, unless somebody had reported it.</p>
      <p>Deleting your account removes your email address, username, sign-ins, profile, lists, ratings, reviews, replies, votes, messages, reactions, poll votes, follows, blocks and appeals straight away. Four things stay:</p>
      <ul className="ladder">
        <li>An empty account under a random name. Any strikes, bans and mutes it had stay for as long as it says below, but not the copies of what you posted.</li>
        <li>Reports you sent, without what you wrote in them.</li>
        <li>What the log described below already says, until it&apos;s a year old.</li>
        <li>If you&apos;re banned at the time, a fingerprint of your email address until the ban ends, so it can&apos;t be used to join again. We can&apos;t read the address from it.</li>
      </ul>
      <p>Moderation decisions, and changes to reviews, messages, public lists and accounts, are also kept in a log that nobody can edit, so that moderators can be held to account. It can include usernames and the text of a post. Each entry is deleted after a year.</p>
      <p>Strikes go after a year too, and so do reports that have been dealt with, mutes and bans that have ended, their appeals, and complaints we&apos;ve answered. A ban that&apos;s still running stays until a year after it ends. If something of yours was removed and you appealed, the answer stays for as long as it&apos;s removed, because it can only be appealed once.</p>
      <p>We copy the whole database once a day in case something breaks, and keep the last 14 copies. What you delete goes from the site at once, and from those copies as new ones replace them.</p>

      <h2 className="small">Your choices</h2>
      <p>You can take anything off your list, and edit or delete your reviews and lists. On <Link href="/account">your account page</Link> you can change your username or email address, download a copy of your data, or delete your account. That works even if you&apos;re banned, except for changing your name or email.</p>
      <EmailUs />

      <h2 className="small">Age</h2>
      <p>Accounts are for people aged 18 or older. If you think someone younger has one, tell us.</p>

      <h2 className="small">Changes</h2>
      <p>If this page changes, the date at the top changes too.</p>
    </div>
  );
}
