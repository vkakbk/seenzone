import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Chat } from "@/components/chat";
import { Gate } from "@/components/gate";
import { Icon } from "@/components/icon";
import { Nights } from "@/components/nights";
import { RoomControls } from "@/components/room-controls";
import { browseOnly } from "@/lib/env";
import { nights } from "@/lib/nights";
import { notices } from "@/lib/people";
import { placeName } from "@/lib/place";
import { messages, openRooms, roomInfo } from "@/lib/rooms";
import { share, tall } from "@/lib/share";
import { getViewer } from "@/lib/supabase";

/** Which film it's about is on the Rooms page for everyone, so a shared link can say it. Nothing said inside is shown. */
export async function generateMetadata({ params }: PageProps<"/room/[id]">): Promise<Metadata> {
  const { id } = await params, open = browseOnly() ? undefined : (await openRooms()).find((r) => String(r.id) === id);
  return { ...(open ? share(`${placeName(open)}: chat room`, "People who've just seen it are talking it over. Come in once you have too.", tall(open.poster_path)) : { title: "Chat room" }), robots: { index: false } };
}

export default async function RoomPage({ params }: PageProps<"/room/[id]">) {
  const { id } = await params;
  if (browseOnly() || !/^[1-9]\d{0,14}$/.test(id)) notFound();
  const viewer = await getViewer();
  if (!viewer) redirect(`/signin?next=/room/${id}`);
  const info = await roomInfo(Number(id));
  const planned = await nights({ room: Number(id) });
  if (!info && planned.length) {
    const n = planned[0];
    return (
      <div className="wrap">
        <h1>{placeName(n)}</h1>
        <p>This room isn&apos;t open yet. It opens for its room night if {n.needed} people say they&apos;re coming.{!n.seen && " You have until then to watch it."}</p>
        <Nights list={planned} />
        <p><Link className="button quiet" href={n.season_number === null ? `/movie/${n.tmdb_id}` : `/tv/${n.tmdb_id}?season=${n.season_number}`}>Back to {n.title}</Link></p>
      </div>
    );
  }
  if (!info) notFound();
  const name = placeName(info);
  const back = `/${info.media_type}/${info.tmdb_id}${info.season_number === null ? "" : `?season=${info.season_number}`}`;
  const staff = viewer.role !== "member";
  if (info.state === "closed") return (
    <div className="wrap">
      <h1>This room is closed</h1>
      <p><Link className="button quiet" href={back}>Back to {name}</Link></p>
      {staff && <RoomControls id={info.id} state={info.state} slow={info.slow_seconds} />}
    </div>
  );
  if ((await notices())?.banned) return (
    <div className="wrap">
      <h1>You can&apos;t come in</h1>
      <p>Banned accounts can&apos;t use the rooms.</p>
      <p><Link className="button" href="/account">See why, or appeal</Link></p>
    </div>
  );
  if (!info.can_read) return <Gate room={info.id} name={name} back={back} />;
  return (
    <div className="room">
      <header>
        <Link href="/rooms" className="button quiet small back"><Icon name="left" size={18} /><span>All rooms</span></Link>
        <h1><Link href={back}>{name}</Link></h1>
        {staff && <details><summary>Room controls</summary><RoomControls id={info.id} state={info.state} slow={info.slow_seconds} /></details>}
      </header>
      <Nights list={planned.slice(0, 1)} here />
      <Chat key={info.id} info={info} initial={await messages(info.id)} me={{ username: viewer.username, staff }} staff={staff} />
    </div>
  );
}
