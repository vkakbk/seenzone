import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { addressOf, counter, groupOf } from "@/lib/address";
import { cookieOptions, policy } from "@/lib/policy";
import { listed } from "@/lib/share";
import { SLOW_DOWN } from "@/lib/slow-down";

// These ask TMDB on the visitor's behalf. A whole office or phone network can share one address, so the limits are far above what one person needs.
const LOOKS_UP = /^\/(?:$|search|browse|tonight|credits|movie|tv|person|series|welcome)/;
const typing = counter(240, 60_000), pages = counter(240, 60_000);

/** Keeps the sign-in session fresh, and tells browsers what these pages may load. */
export async function proxy(request: NextRequest) {
  // A broken address like /movie/%E0%A4%A would otherwise be a server error.
  try { decodeURIComponent(request.nextUrl.pathname); } catch { return NextResponse.rewrite(new URL("/not-found-here", request.url)); }
  const path = request.nextUrl.pathname, suggesting = path === "/search/suggest";
  // A link being fetched ahead of a click only gets the page's empty frame, which doesn't ask TMDB for anything.
  if (LOOKS_UP.test(path) && request.headers.get("next-router-prefetch") !== "1" && !(suggesting ? typing : pages)(groupOf(addressOf(request.headers)), Date.now())) {
    const headers = { "retry-after": "60", "cache-control": "no-store" };
    return suggesting ? NextResponse.json([], { status: 429, headers }) : new NextResponse(SLOW_DOWN, { status: 429, headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  let response = NextResponse.next({ request });
  if (url && key && request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) {
    const db = createServerClient(url, key, {
      cookieOptions: cookieOptions(url),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list, headers) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    });
    await db.auth.getClaims();
  }
  response.headers.set("content-security-policy", policy(url, request.headers.get("host"), process.env.NODE_ENV === "development"));
  if (!listed()) response.headers.set("x-robots-tag", "noindex, nofollow");
  return response;
}

export const config = { matcher: ["/((?!_next/|favicon.ico|sw.js|offline.html|.*\\.(?:svg|png|webmanifest)$).*)"] };
