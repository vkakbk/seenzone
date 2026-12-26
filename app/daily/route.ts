import { browseOnly } from "@/lib/env";
import { freshenAll } from "@/lib/freshen";
import { alertAdmins, note } from "@/lib/report";
import { adminClient } from "@/lib/supabase";

export const maxDuration = 300;

/**
 * The daily job: looks old titles up again and tidies away what's expired. On Vercel vercel.json makes this private, so only its scheduler
 * can call it. Anywhere else it's still safe to leave open, because the database refuses a second run within 6 hours.
 */
export async function POST() {
  if (browseOnly()) return Response.json({ ran: false });
  try {
    const { data: go, error } = await adminClient().rpc("start_daily");
    if (error) throw error;
    if (!go) return Response.json({ ran: false });
    const { data: due } = await adminClient().rpc("complaints_due");
    if (due) await alertAdmins(`${due === 1 ? "a complaint needs" : `${due} complaints need`} an answer within a day. See Moderate, Complaints.`);
    const { saved, finished } = await freshenAll(Date.now() + 240_000);
    const { error: failed } = await adminClient().rpc("end_daily", { p_titles: saved });
    if (failed) throw failed;
    return Response.json({ ran: true, saved, finished });
  } catch (error) {
    console.error("The daily job failed", error);
    await note("daily job", error);
    return Response.json({ ran: false }, { status: 500 });
  }
}
