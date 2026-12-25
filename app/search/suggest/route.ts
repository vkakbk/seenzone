import type { NextRequest } from "next/server";
import { search } from "@/lib/tmdb";

export type Suggestion = { href: string; name: string; detail: string; picture: string | null; person: boolean };

/** What to show under the search box while someone is still typing. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 100);
  if (q.length < 2) return Response.json([]);
  try {
    const { all } = await search(q, 1);
    const list: Suggestion[] = all.slice(0, 7).map((r) => (r.kind === "person"
      ? { href: `/person/${r.person.id}`, name: r.person.name, detail: r.person.role || "Person", picture: r.person.photo, person: true }
      : { href: `/${r.card.type}/${r.card.id}`, name: r.card.name, detail: [r.card.type === "movie" ? "Film" : "TV", r.card.year].filter(Boolean).join(", "), picture: r.card.poster, person: false }));
    return Response.json(list, { headers: { "cache-control": "private, max-age=300" } });
  } catch {
    return Response.json([], { status: 503 }); // the box still works without suggestions
  }
}
