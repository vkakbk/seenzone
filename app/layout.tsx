import type { Metadata, Viewport } from "next";
import { Anton, Archivo } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { browseOnly } from "@/lib/env";
import { bellCount } from "@/lib/bell";
import { LOOK_SCRIPT } from "@/lib/look";
import { isStaff, modWaiting, notices } from "@/lib/people";
import { getViewer } from "@/lib/supabase";
import { When } from "@/components/when";
import { Bell } from "@/components/bell";
import { LookPicker } from "@/components/look-picker";
import { Menu } from "@/components/menu";
import { OfflineReady } from "@/components/offline-ready";
import { SearchBox } from "@/components/search-box";
import { Tabs } from "@/components/tabs";
import { signOut } from "./actions";
import "./globals.css";

const anton = Anton({ variable: "--font-anton", weight: "400", subsets: ["latin"] });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"] });

export const metadata: Metadata = {
  // Where the preview picture is. Vercel fills in the project's own web address when it builds.
  metadataBase: new URL(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3100"),
  title: { default: "Seenzone", template: "%s | Seenzone" },
  description: "Track what you've seen, write one honest review, and talk it over in a room full of people who've just seen it too.",
  openGraph: { type: "website", siteName: "Seenzone" },
  twitter: { card: "summary_large_image" },
  icons: { apple: "/apple-touch-icon.png" },
  appleWebApp: { title: "Seenzone", statusBarStyle: "black" },
};
export const viewport: Viewport = { themeColor: "#0b0e1a", colorScheme: "dark light" };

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
  if (browseOnly()) return <span className="hint">Browse-only preview</span>;
  const viewer = await getViewer();
  if (!viewer) return <><Link href="/signin" className="sign-in">Sign in</Link><Link href="/join" className="button">Join</Link></>;
  const [bell, waiting] = await Promise.all([bellCount(), isStaff(viewer.role) ? modWaiting() : 0]);
  return (
    <>
    <Bell key={bell} first={bell} />
    <Menu name={viewer.username} colour={viewer.colour} picture={viewer.picture} news={waiting}>
      <Link href="/following">Following</Link>
      <Link href="/account">Your account</Link>
      {isStaff(viewer.role) && <Link href="/mod">Moderate{waiting > 0 && <Badge n={waiting} what="waiting" />}</Link>}
      <LookPicker />
      <form action={signOut}><button className="plain">Sign out</button></form>
    </Menu>
    </>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${anton.variable} ${archivo.variable}`} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: LOOK_SCRIPT }} />
        {/* Sent with cookies, so it also loads on a preview that sits behind a login. */}
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
        <a href="#main" className="skip">Skip to content</a>
        <Suspense fallback={null}><BanNotice /></Suspense>
        <header className="top">
          <Link href="/" className="brand">Seenzone</Link>
          <nav aria-label="Main">
            <Link href="/browse">Films</Link>
            <Link href="/browse?type=tv">TV</Link>
            <Link href="/tonight">Tonight</Link>
            {!browseOnly() && <><Link href="/rooms">Rooms</Link><Link href="/seen">My list</Link></>}
          </nav>
          <SearchBox />
          <div className="account"><Suspense fallback={null}><Account /></Suspense></div>
        </header>
        <main id="main">{children}</main>
        <footer className="foot">
          <a href="https://www.themoviedb.org" aria-label="The Movie Database">
            <Image src="/tmdb.svg" alt="TMDB" width={154} height={20} unoptimized />
          </a>
          <p>Film and TV data and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
          <LookPicker />
          <Link href="/rules">Rules</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/complaint">Complaints</Link>
          <Link href="/about">About and credits</Link>
        </footer>
        <Suspense fallback={null}><Tabs browseOnly={browseOnly()} /></Suspense>
        <OfflineReady />
      </body>
    </html>
  );
}
