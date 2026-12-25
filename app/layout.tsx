import type { Metadata } from "next";
import { Anton, Archivo } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { browseOnly } from "@/lib/env";
import { myAsks } from "@/lib/rooms";
import { getViewer } from "@/lib/supabase";
import { signOut } from "./actions";
import "./globals.css";

const anton = Anton({ variable: "--font-anton", weight: "400", subsets: ["latin"] });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Seenzone", template: "%s | Seenzone" },
  description: "Find any film or show, and keep track of what you've seen.",
};

async function Account() {
  if (browseOnly()) return <span className="who">Browse-only preview</span>;
  const viewer = await getViewer();
  if (!viewer) return <><Link href="/rooms">Rooms</Link><Link href="/signin">Sign in</Link><Link href="/join" className="button">Join</Link></>;
  const news = (await myAsks()).filter((a) => a.is_news).length;
  return (
    <>
      {viewer.role !== "member" && <Link href="/mod">Moderate</Link>}
      <Link href="/rooms">Rooms{news > 0 && <b className="badge"><span className="sr">, </span>{news}<span className="sr"> just opened</span></b>}</Link>
      <Link href="/seen">My list</Link>
      <span className="who">{viewer.username}</span>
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
        <main id="main">{children}</main>
        <footer className="foot">
          <a href="https://www.themoviedb.org" aria-label="The Movie Database">
            <Image src="/tmdb.svg" alt="TMDB" width={154} height={20} unoptimized />
          </a>
          <p>Film and TV data and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
          <Link href="/about">About and credits</Link>
        </footer>
      </body>
    </html>
  );
}
