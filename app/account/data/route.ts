import { browseOnly } from "@/lib/env";
import { getViewer, userClient } from "@/lib/supabase";
import { report } from "@/lib/report";

/** Everything Seenzone has about you, as a file. */
export async function GET() {
  if (browseOnly() || !(await getViewer())) return new Response("Sign in first.", { status: 401 });
  const { data, error } = await (await userClient()).rpc("my_data");
  if (error || !data) {
    report("my_data failed", error);
    return new Response("That didn't work. Go back and try again.", { status: 500 });
  }
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="seenzone-data.json"', "cache-control": "no-store" },
  });
}
