import Image from "next/image";
import Link from "next/link";
import type { Department, Person } from "@/lib/credits";
import { Shelf } from "./shelf";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => [...w][0]).filter((_, i, all) => i === 0 || i === all.length - 1).join("");
const eps = (n: number) => `${n} episode${n === 1 ? "" : "s"}`;

/** The same round crop for everyone, and initials when TMDB has no photo. */
export function Face({ person, size }: { person: Pick<Person, "name" | "photo">; size: number }) {
  if (!person.photo) return <span className="face" aria-hidden="true">{initials(person.name)}</span>;
  return <Image className="face" src={`https://image.tmdb.org/t/p/${size > 60 ? "w185" : "w45"}${person.photo}`} alt="" width={size} height={size} unoptimized loading="lazy" />;
}

export function Rows({ people }: { people: Person[] }) {
  return (
    <ul className="people">
      {people.map((p) => (
        <li key={p.id}><Link href={`/person/${p.id}`} prefetch={false}><Face person={p} size={48} /><span><b>{p.name}</b><span>{p.role}{p.episodes ? `${p.role ? ", " : ""}${eps(p.episodes)}` : ""}</span></span></Link></li>
      ))}
    </ul>
  );
}

/** The leads in a row, then everybody TMDB lists. */
export function CastAndCrew({ cast, crew }: { cast: Person[]; crew: Department[] }) {
  const crewCount = new Set(crew.flatMap((d) => d.people.map((p) => p.id))).size;
  if (!cast.length && !crewCount) return null;
  return (
    <section>
      <h2>Cast and crew</h2>
      {cast.length > 0 && (
        <Shelf kind="leads" label="Leading cast">
          {cast.slice(0, 12).map((p) => <li key={p.id}><Link href={`/person/${p.id}`} prefetch={false}><Face person={p} size={132} /><b>{p.name}</b><span>{p.role}</span></Link></li>)}
        </Shelf>
      )}
      {cast.length > 0 && <details className="everyone"><summary>Full cast <span>{cast.length}</span></summary><Rows people={cast} /></details>}
      {crewCount > 0 && (
        <details className="everyone">
          <summary>Full crew <span>{crewCount}</span></summary>
          {crew.map((d) => <section key={d.name}><h3>{d.name}</h3><Rows people={d.people} /></section>)}
        </details>
      )}
    </section>
  );
}
