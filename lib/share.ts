import type { Metadata } from "next";

/** How a link to a page looks when it's pasted into a chat. Without a picture it gets the site's own. */
export function share(title: string, description?: string | null, picture?: { url: string; width: number; height: number } | null): Metadata {
  const words = description ? shorten(description) : undefined;
  return {
    title, description: words,
    openGraph: { type: "website", siteName: "Seenzone", title, description: words, ...(picture && { images: [picture] }) },
    ...(picture && { twitter: { card: picture.width > picture.height ? "summary_large_image" as const : "summary" as const } }),
  };
}

/** Cuts at a word, well inside what chats show. */
export function shorten(text: string, most = 200): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= most ? t : `${t.slice(0, most - 1).replace(/\s+\S*$/, "")}…`;
}
export const wide = (path: string | null | undefined) => (path ? { url: `https://image.tmdb.org/t/p/w1280${path}`, width: 1280, height: 720 } : null);
export const tall = (path: string | null | undefined) => (path ? { url: `https://image.tmdb.org/t/p/w500${path}`, width: 500, height: 750 } : null);

/** The site's own address, which previews need for their picture. Set SITE_URL online: hosts don't always say where a site lives. */
export function siteAddress(from: Record<string, string | undefined> = process.env): URL {
  const host = from.VERCEL_PROJECT_PRODUCTION_URL || from.VERCEL_URL;
  return new URL(from.SITE_URL?.trim() || (host ? `https://${host}` : "http://localhost:3100"));
}

/** Search engines are kept out until SEENZONE_LISTED is 1. */
export const listed = () => process.env.SEENZONE_LISTED === "1";
