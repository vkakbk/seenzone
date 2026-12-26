import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { cache } from "react";
import { browseOnly, env } from "./env";
import { cookieOptions } from "./policy";
import { report } from "./report";

/** Acts as the signed-in person. Row security applies. */
export async function userClient() {
  await io(); // the session check reads the clock
  const jar = await cookies();
  return createServerClient(env("SUPABASE_URL"), env("SUPABASE_PUBLISHABLE_KEY"), {
    cookieOptions: cookieOptions(env("SUPABASE_URL")),
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => jar.set(name, value, options));
        } catch {
          // Pages can't set cookies. proxy.ts refreshes the session instead.
        }
      },
    },
  });
}

/**
 * Only for asking for codes and checking them. The sign-in service trusts the visitor's address from us because of the secret key, so its own
 * limits are counted for each visitor and not for the whole site. Only the sign-in half is handed out: with this key the rest would skip row security.
 */
export async function signInService(address: string) {
  await io();
  const jar = await cookies();
  return createServerClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    cookieOptions: cookieOptions(env("SUPABASE_URL")),
    global: { headers: { "sb-forwarded-for": address } },
    cookies: { getAll: () => jar.getAll(), setAll: (list) => list.forEach(({ name, value, options }) => jar.set(name, value, options)) },
  }).auth;
}

/** Bypasses row security. Only call it after checking who is asking. */
export function adminClient() {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const getViewer = cache(async () => {
  if (browseOnly()) return null;
  const db = await userClient();
  const { data } = await db.auth.getUser();
  if (!data.user) return null;
  const { data: profile, error } = await db
    .from("profiles")
    .select("username, role, colour, picture:titles!picture_title(poster_path)")
    .eq("id", data.user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) report("The profile could not be read", error);
  return profile ? { id: data.user.id, username: profile.username as string, role: profile.role as string, email: data.user.email ?? null, colour: profile.colour as number, picture: (profile.picture as unknown as { poster_path: string | null } | null)?.poster_path ?? null } : null;
});
