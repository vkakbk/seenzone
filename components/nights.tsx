import { io } from "next/cache";
import type { Night } from "@/lib/nights";
import { getViewer } from "@/lib/supabase";
import { NightRow } from "./night";

/** Room nights in order of time. */
export async function Nights({ list, named, here }: { list: Night[]; named?: boolean; here?: boolean }) {
  if (!list.length) return null;
  const viewer = await getViewer();
  await io();
  const now = new Date().toISOString();
  return <ul className="nights" aria-label="Room nights">{list.map((n) => <NightRow key={n.id} night={n} named={named} here={here} signedIn={!!viewer} staff={!!viewer && viewer.role !== "member"} on={new Date(n.starts_at).toISOString() <= now} />)}</ul>;
}
