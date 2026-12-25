import Link from "next/link";
import { hideHighlight, reportMessage } from "@/app/room-actions";
import type { MediaType } from "@/lib/filters";
import { highlights } from "@/lib/rooms";
import { ActButton } from "./act-button";
import { Report } from "./report";
import { splitSpoilers, withoutMarks } from "@/lib/spoilers";
import { Hidden } from "./review-text";
import { Spoiler } from "./spoiler";
import { When } from "./when";

/** The best-liked messages of rooms that have gone quiet. Covered until tapped if you haven't seen it. */
export async function Highlights({ type, id, season }: { type: MediaType; id: number; season: number | null }) {
  const list = await highlights(type, id, season);
  if (!list.length) return null;
  const rooms = Map.groupBy(list, (m) => m.room_id);
  return (
    <section className="highlights">
      <h2>From the {rooms.size === 1 ? "room" : "rooms"}</h2>
      <p className="hint">What people liked most before {rooms.size === 1 ? "it" : "they"} went quiet. Only signed-in members see this.</p>
      {[...rooms].map(([room, said]) => (
        <div key={room}>
          {said[0].episode_number !== null && <h3>Episode {said[0].episode_number}</h3>}
          <ul>
            {said.map((m) => (
              <li key={m.id}>
                {m.seen || m.mine ? <blockquote>{splitSpoilers(m.body).map((p, i) => (p.spoiler ? <Hidden key={i}>{p.text}</Hidden> : p.text))}</blockquote> : <Spoiler label={`message by ${m.username}`}>{withoutMarks(m.body)}</Spoiler>}
                <p className="meta"><Link href={`/user/${m.username}`}><b>{m.username}</b></Link><When at={m.created_at} only="date" />
                  <span>{Object.entries(m.reactions).sort((a, b) => b[1] - a[1]).map(([e, n]) => <span key={e} className="count">{e} {n}</span>)}</span></p>
                <div className="row">
                  {m.mine ? <ActButton className="plain" sure="Take it off this page? It stays in the room." act={hideHighlight.bind(null, m.id)}>Take mine off</ActButton>
                    : m.seen && <Report what={`${m.username}'s message`} send={reportMessage.bind(null, m.id)} />}
                </div>
              </li>
            ))}
          </ul>
          <p><Link className="button quiet small" href={`/room/${room}`}>Read the whole room</Link></p>
        </div>
      ))}
    </section>
  );
}
