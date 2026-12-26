import { connection } from "next/server";
import { browseOnly } from "@/lib/env";
import { adminClient } from "@/lib/supabase";

/** For an outside service to check every few minutes. Says only whether things work. */
export async function GET() {
  await connection();
  const answer = (ok: boolean, what: string) => Response.json({ ok, what }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
  if (browseOnly()) return answer(true, "browse-only");
  try {
    const { data, error } = await adminClient().rpc("daily_ok").abortSignal(AbortSignal.timeout(5000));
    if (error) return answer(false, "database");
    return data ? answer(true, "all") : answer(false, "daily job");
  } catch {
    return answer(false, "database");
  }
}
