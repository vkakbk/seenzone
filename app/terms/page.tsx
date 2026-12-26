import type { Metadata } from "next";
import Link from "next/link";
import { ComplaintsContact } from "@/components/complaints-contact";

export const metadata: Metadata = { title: "Terms", description: "What you agree to when you use Seenzone, in plain words." };

export default function Terms() {
  return (
    <div className="wrap prose">
      <h1>Terms</h1>
      <p className="hint">Last updated 26 December 2026</p>
      <p>These are the terms for using Seenzone. <Link href="/rules">The rules</Link> and <Link href="/privacy">the privacy page</Link> are part of them. If you don&apos;t agree with them, please don&apos;t use the site.</p>

      <h2 className="small">What Seenzone is</h2>
      <p>A small, non-commercial site for keeping track of films and TV, reviewing them and talking about them. It&apos;s free. There are no adverts, subscriptions or payments. It doesn&apos;t show or link to pirated films, and trailers play from YouTube.</p>

      <h2 className="small">Your account</h2>
      <ul className="ladder">
        <li>You need to be 18 or older to have one.</li>
        <li>One person, one account. Don&apos;t let someone else use yours, and don&apos;t share your sign-in codes.</li>
        <li>You can delete it whenever you like, from <Link href="/account">your account page</Link>.</li>
      </ul>

      <h2 className="small">What you write</h2>
      <p>It stays yours. By posting it you let Seenzone store it and show it on the site, to the people the privacy page describes, for as long as it&apos;s here. We don&apos;t sell it. You&apos;re responsible for what you post.</p>

      <h2 className="small">What you can&apos;t post or do</h2>
      <p>As well as the rules, don&apos;t post or share anything that:</p>
      <ul className="ladder">
        <li>belongs to someone else and you have no right to use</li>
        <li>is sexually explicit, or invades someone&apos;s privacy or body</li>
        <li>harasses or insults someone for who they are, or stirs up hatred or violence between groups</li>
        <li>harms children in any way</li>
        <li>pretends to be someone else, or is false and meant to mislead or cheat people</li>
        <li>threatens a country&apos;s security or public order, or encourages a crime</li>
        <li>promotes money laundering, gambling or gaming that isn&apos;t allowed</li>
        <li>carries a virus or anything else made to break a computer</li>
        <li>breaks any other law that applies to you</li>
      </ul>
      <p>Don&apos;t try to break into the site, get at other people&apos;s data, copy it in bulk with a program, or run accounts automatically.</p>

      <h2 className="small">What we can do</h2>
      <p>We can remove what breaks these terms, and mute, suspend or ban an account. You&apos;ll be told why, and you can appeal. We also remove things, or give information to the authorities, when the law requires it.</p>

      <h2 className="small">Other people&apos;s work</h2>
      <p>Film and TV details and pictures come from TMDB, and where-to-watch listings from JustWatch. They belong to their owners. See <Link href="/about">credits</Link>.</p>

      <h2 className="small">No promises</h2>
      <p>Seenzone comes as it is. It can have mistakes, be offline, lose something or close down, and film details and dates can be wrong. As far as the law allows, we aren&apos;t liable for loss that comes from using it. Nothing here takes away rights the law gives you.</p>

      <h2 className="small" id="complaints">Complaints</h2>
      <p>Anyone can <Link href="/complaint">make a complaint</Link>, with or without an account. We answer within 7 days, or 24 hours for the most serious kinds.</p>
      <ComplaintsContact />

      <h2 className="small">Changes</h2>
      <p>If these terms change, the date at the top changes too. If you carry on using Seenzone after that, the new ones apply.</p>
    </div>
  );
}
