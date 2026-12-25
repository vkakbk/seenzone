import Link from "next/link";
import { featured } from "@/lib/people";
import { Poster } from "./poster";

/** One or two big releases to gather round. */
export async function Featured() {
  const list = await featured();
  if (!list.length) return null;
  return (
    <section className="big-ones">
      <h2>Big right now</h2>
      <ul>
        {list.map((f) => {
          const open = f.state === "open";
          return (
            <li key={`${f.media_type}:${f.tmdb_id}`}>
              <Poster path={f.poster_path} name={f.title} size={342} eager />
              <div>
                <h3><Link href={`/${f.media_type}/${f.tmdb_id}`}>{f.title}</Link></h3>
                {f.needed !== null && <p>{open ? "The room is open. Come in." : f.media_type === "tv" ? "Every episode can have its own room." : `${f.asks} of ${f.needed} people have asked for the room.`}</p>}
                <Link className="button" href={open ? `/room/${f.room_id}` : `/${f.media_type}/${f.tmdb_id}`}>{open ? "Enter the room" : "Seen it? Say so"}</Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
