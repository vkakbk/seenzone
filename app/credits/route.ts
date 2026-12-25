import type { NextRequest } from "next/server";
import { getTitle } from "@/lib/tmdb";

/** Everyone in a title. Hundreds of people for a long show, so the page only asks when someone opens the list. */
export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type"), id = request.nextUrl.searchParams.get("id") ?? "";
  if ((type !== "movie" && type !== "tv") || !/^[1-9]\d{0,8}$/.test(id)) return new Response(null, { status: 404 });
  try {
    const { cast, crew } = await getTitle(type, Number(id));
    return Response.json({ cast, crew });
  } catch {
    return new Response(null, { status: 502 });
  }
}
