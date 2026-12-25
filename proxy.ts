import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions, policy } from "@/lib/policy";

/** Keeps the sign-in session fresh, and tells browsers what these pages may load. */
export async function proxy(request: NextRequest) {
  // A broken address like /movie/%E0%A4%A would otherwise be a server error.
  try { decodeURIComponent(request.nextUrl.pathname); } catch { return NextResponse.rewrite(new URL("/not-found-here", request.url)); }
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
  return response;
}

export const config = { matcher: ["/((?!_next/|favicon.ico|sw.js|offline.html|.*\\.(?:svg|png|webmanifest)$).*)"] };
