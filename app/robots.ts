import type { MetadataRoute } from "next";
import { listed } from "@/lib/share";

/**
 * While the site isn't listed, nothing is closed here on purpose: a search engine has to be able to open a page to read that it shouldn't
 * list it (proxy.ts says so on every page), and chats have to be able to open one to show a preview.
 */
export default function robots(): MetadataRoute.Robots {
  // These are different for everyone, or ask TMDB something new each time.
  return { rules: { userAgent: "*", ...(listed() ? { disallow: ["/search", "/tonight", "/credits", "/browse?", "/mod", "/account", "/complaint/"] } : { allow: "/" }) } };
}
