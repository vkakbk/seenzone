import "server-only";
import { getViewer, userClient } from "./supabase";

export type Notice = {
  kind: "reply" | "mention" | "review_reply" | "room" | "follow" | "match_ask" | "match_yes" | "taste_ask" | "taste_yes" | "star_new" | "star_out" | "night" | "night_new" | "night_off" | "list_invite" | "list_join" | "list_removed" | "list_ok" | "review_removed" | "review_ok" | "strike" | "appeal_yes" | "appeal_no";
  at: string; unread: boolean; who: string | null; title: string | null; season: number | null; episode: number | null; room_id: number | null; words: string | null;
};

export async function myBell(): Promise<Notice[]> {
  const { data, error } = await (await userClient()).rpc("my_bell");
  if (error) throw error;
  return data as Notice[];
}
export async function bellCount(): Promise<number> {
  if (!(await getViewer())) return 0;
  const { data, error } = await (await userClient()).rpc("bell_count");
  if (error) throw error;
  return data as number;
}
