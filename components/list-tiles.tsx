import Image from "next/image";
import Link from "next/link";
import type { ListCard } from "@/lib/lists";

const STATE = { held: "Waiting for a moderator", removed: "Removed by a moderator" };

export function ListTiles({ lists, mine }: { lists: ListCard[]; mine: boolean }) {
  return (
    <ul className="lists">
      {lists.map((l) => (
        <li key={l.id}>
          <Link href={`/list/${l.id}`}>
            <span className="fan" aria-hidden="true">{[0, 1, 2, 3].map((i) => (l.posters[i] ? <Image key={i} src={`https://image.tmdb.org/t/p/w154${l.posters[i]}`} alt="" width={92} height={138} unoptimized loading="lazy" /> : <span key={i} />))}</span>
            <b>{l.name}</b>{l.invited && <span className="mod">You&apos;re invited</span>}
            <span className="hint">{l.count} {l.count === 1 ? "title" : "titles"}{l.by ? `, by ${l.by}` : mine && `, ${l.status !== "visible" ? STATE[l.status].toLowerCase() : l.public ? "public" : "only you"}`}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
