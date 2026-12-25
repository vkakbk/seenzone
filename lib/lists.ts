import "server-only";
import type { MediaType } from "./filters";
import { getViewer, userClient } from "./supabase";

export type ListCard = { id: number; name: string; public: boolean; status: "visible" | "held" | "removed"; count: number; posters: string[]; /** Whose it is, when it isn't yours */ by?: string; invited?: boolean };
export type ListPerson = { username: string; colour: number; picture: string | null; joined: boolean };
export type ListItem = { type: MediaType; id: number; name: string; poster: string | null; year: number | null; by: string | null };
export type FullList = ListCard & { about: string; owner: string; colour: number; picture: string | null; mine: boolean; role: "owner" | "member" | "invited" | null; people: ListPerson[]; items: ListItem[] };
export type Tick = { id: number; name: string; has: boolean };
export type QueuedList = { id: number; author: string; name: string; about: string; status: "visible" | "held"; hold_reason: string | null; titles: string | null; reports: { reason: string; details: string | null }[] };

async function call<T>(name: string, args?: object): Promise<T> {
  const { data, error } = await (await userClient()).rpc(name, args);
  if (error) throw error;
  return data as T;
}
export const listsOf = (username: string) => call<ListCard[]>("lists_of", { p_username: username });
export const getList = (id: number) => call<FullList | null>("get_list", { p_id: id });
export const listsFor = async (type: MediaType, id: number): Promise<Tick[]> => ((await getViewer()) ? call<Tick[]>("lists_for", { p_type: type, p_tmdb_id: id }) : []);
export const modLists = () => call<QueuedList[]>("mod_lists");
