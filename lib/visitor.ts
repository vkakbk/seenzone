import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { env } from "./env";
import { report } from "./report";
import { adminClient } from "./supabase";
import { addressOf, groupOf } from "./address";

type Limit = "code" | "code_day" | "code_to" | "guess" | "guess_for" | "problem" | "complaint";

/** A fingerprint that can't be turned back into the address without the site's own key. */
const print = (what: string) => createHmac("sha256", env("SUPABASE_SECRET_KEY")).update(what).digest("hex").slice(0, 40);

export const visitorAddress = async () => addressOf(await headers());

/** One more go for this visitor, and for the email address it's about if there is one. The database keeps count, so it's the same on every server. */
export async function visitorMay(limits: Limit[], about?: { limit: Limit; email: string }): Promise<boolean> {
  const who = print(`visitor:${groupOf(await visitorAddress())}`);
  const asks = limits.map((what) => ({ p_who: who, p_what: what as string }));
  for (const ask of about ? [...asks, { p_who: print(`email:${about.email}`), p_what: about.limit }] : asks) {
    const { data, error } = await adminClient().rpc("visitor_may", ask);
    if (error) { report("visitor_may failed", error); return false; }
    if (!data) return false;
  }
  return true;
}
