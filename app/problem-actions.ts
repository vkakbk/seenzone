"use server";
import { browseOnly } from "@/lib/env";
import { note } from "@/lib/report";
import { placeOf, scrub } from "@/lib/scrub";
import { visitorMay } from "@/lib/visitor";

/** A page that broke in someone's browser. Anyone can send one, so they're limited, marked as unproven, and never set off an alert. */
export async function reportBrowserProblem(path: string, words: string): Promise<void> {
  if (browseOnly() || typeof path !== "string" || typeof words !== "string" || !path.startsWith("/")) return;
  if (await visitorMay(["problem"])) await note(`browser ${placeOf(path.slice(0, 300))}`, scrub(words), true);
}
