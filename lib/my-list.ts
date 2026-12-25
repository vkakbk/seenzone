// Sorting and searching My list.
import { parsePage, type MediaType, type Params } from "./filters.ts";

export type ListKind = "seen" | "want";
export type ListView = { q: string; sort: string; type?: MediaType; page: number };

/** The first one is what you get without choosing. */
export const SORTS: Record<ListKind, { value: string; label: string }[]> = {
  seen: [{ value: "marked", label: "Recently added" }, { value: "watched", label: "Date watched" }, { value: "rating", label: "Your rating" }, { value: "title", label: "Title" }, { value: "new", label: "Newest first" }, { value: "old", label: "Oldest first" }],
  want: [{ value: "marked", label: "Recently added" }, { value: "title", label: "Title" }, { value: "new", label: "Newest first" }, { value: "old", label: "Oldest first" }],
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Reads the address bar. Anything malformed is ignored. */
export function parseList(params: Params, kind: ListKind): ListView {
  const type = one(params.type);
  return {
    q: one(params.q).trim().slice(0, 100),
    sort: SORTS[kind].find((s) => s.value === one(params.sort))?.value ?? "marked",
    type: type === "movie" || type === "tv" ? type : undefined,
    page: parsePage(params),
  };
}

export function listHref(kind: ListKind, v: Partial<ListView>): string {
  const p = new URLSearchParams();
  if (kind === "want") p.set("show", "want");
  if (v.q) p.set("q", v.q);
  if (v.sort && v.sort !== "marked") p.set("sort", v.sort);
  if (v.type) p.set("type", v.type);
  if (v.page && v.page > 1) p.set("page", String(v.page));
  return p.size ? `/seen?${p}` : "/seen";
}
