import Link from "next/link";
import { seenAmong } from "@/lib/seen";
import { shortName } from "@/lib/series";
import { getSeries } from "@/lib/tmdb";
import { Grid } from "./grid";

/** The rest of a film's series, on its page. It's an extra, so if TMDB doesn't answer it's left out. */
export async function Series({ id }: { id: number }) {
  const s = await getSeries(id).catch(() => null);
  if (!s || s.parts.length < 2) return null;
  return (
    <section>
      <div className="head"><h2>The {s.name.replace(/^the /i, "")} films</h2><Link className="button quiet small" href={`/series/${s.id}`}>All {s.parts.length} in order</Link></div>
      <Grid cards={s.parts.map((p, i) => ({ ...p, name: shortName(p.name, s.name), note: `Film ${i + 1}` }))} seen={await seenAmong(s.parts)} shelf />
    </section>
  );
}
