import { after } from "next/server";
import { bellCount } from "@/lib/bell";
import { browseOnly } from "@/lib/env";
import { freshen } from "@/lib/freshen";

/** How many things are waiting at the bell. Asked for now and then by open pages. */
export async function GET() {
  if (browseOnly()) return Response.json({ n: 0 });
  after(freshen);
  try {
    return Response.json({ n: await bellCount() }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({}, { status: 503 });
  }
}
