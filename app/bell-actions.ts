"use server";
import { refresh } from "next/cache";
import { adminClient, getViewer, userClient } from "@/lib/supabase";
import { report } from "@/lib/report";

/** Marks everything up to the newest one shown. */
export async function readBell(until: string): Promise<void> {
  if (!(await getViewer()) || typeof until !== "string" || Number.isNaN(Date.parse(until))) return;
  const { error } = await (await userClient()).rpc("read_bell", { p_until: until });
  if (error) report("read_bell failed", error);
}

export async function stopShow(id: number, stop: boolean): Promise<{ error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Your sign-in has expired. Sign in again to do that." };
  if (!Number.isInteger(id) || id < 1 || id >= 2 ** 31) return { error: "That show doesn't exist." };
  const { error } = await adminClient().rpc("stop_show", { p_user: viewer.id, p_tmdb_id: id, p_stop: stop === true });
  if (error) {
    report("stop_show failed", error);
    return { error: "That didn't save. Try again." };
  }
  refresh();
  return {};
}
