import type { Metadata } from "next";
import { Anton, Archivo } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { browseOnly } from "@/lib/env";
import { isStaff, modWaiting, notices } from "@/lib/people";
import { myAsks } from "@/lib/rooms";
import { getViewer } from "@/lib/supabase";
import { When } from "@/components/when";
import { signOut } from "./actions";
import "./globals.css";

const anton = Anton({ variable: "--font-anton", weight: "400", subsets: ["latin"] });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Seenzone", template: "%s | Seenzone" },
  description: "Find any film or show, and keep track of what you've seen.",
};

function Badge({ n, what }: { n: number; what: string }) {
  return <b className="badge"><span className="sr">, </span>{n}<span className="sr"> {what}</span></b>;
}

async function BanNotice() {
  if (browseOnly()) return null;
  const mine = await notices();
  if (!mine?.banned) return null;
  return <p className="ban-notice">You&apos;re banned {mine.banned_until ? <>until <When at={mine.banned_until} /></> : "for good"}. <Link href="/account">See why, or appeal</Link></p>;
}

async function Account() {
  if (browseOnly()) return <span className="who">Browse-only preview</span>;
  const viewer = await getViewer();
  if (!viewer) return <><Link href="/rooms">Rooms</Link><Link href="/signin">Sign in</Link><Link href="/join" className="button">Join</Link></>;
  const [asks, mine, waiting] = await Promise.all([myAsks(), notices(), isStaff(viewer.role) ? modWaiting() : 0]);
  const news = asks.filter((a) => a.is_news).length;
  return (
    <>
      {viewer.role !== "member" && <Link href="/mod">Moderate{waiting > 0 && <Badge n={waiting} what="waiting" />}</Link>}
      <Link href="/rooms">Rooms{news > 0 && <Badge n={news} what="just opened" />}</Link>
      <Link href="/seen">My list</Link>
      <Link href="/account" className="who">{viewer.username}{mine!.unread > 0 && <Badge n={mine!.unread} what="new notices" />}</Link>
      <form action={signOut}><button className="plain">Sign out</button></form>
    </>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${anton.variable} ${archivo.variable}`}>
      <body>
        <a href="#main" className="skip">Skip to content</a>
        <header className="top">
          <Link href="/" className="brand">Seenzone</Link>
          <nav aria-label="Main"><Suspense fallback={null}><Account /></Suspense></nav>
        </header>
        <Suspense fallback={null}><BanNotice /></Suspense>
        <main id="main">{children}</main>
        <footer className="foot">
          <a href="https://www.themoviedb.org" aria-label="The Movie Database">
            <Image src="/tmdb.svg" alt="TMDB" width={154} height={20} unoptimized />
          </a>
          <p>Film and TV data and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
          <Link href="/rules">Rules</Link>
          <Link href="/about">About and credits</Link>
        </footer>
      </body>
    </html>
  );
}
