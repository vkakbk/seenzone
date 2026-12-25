import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Chat } from "@/components/chat";
import { Gate } from "@/components/gate";
import { Icon } from "@/components/icon";
import { RoomControls } from "@/components/room-controls";
import { browseOnly } from "@/lib/env";
import { notices } from "@/lib/people";
import { placeName } from "@/lib/place";
import { messages, roomInfo } from "@/lib/rooms";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Chat room" };

export default async function RoomPage({ params }: PageProps<"/room/[id]">) {
  const { id } = await params;
  if (browseOnly() || !/^[1-9]\d{0,14}$/.test(id)) notFound();
  const viewer = await getViewer();
  if (!viewer) redirect(`/signin?next=/room/${id}`);
  const info = await roomInfo(Number(id));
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
        <Link href="/rooms" className="button quiet small back"><Icon name="left" size={18} />All rooms</Link>
        <h1><Link href={back}>{name}</Link></h1>
        {staff && <details><summary>Room controls</summary><RoomControls id={info.id} state={info.state} slow={info.slow_seconds} /></details>}
      </header>
      <Chat key={info.id} info={info} initial={await messages(info.id)} me={{ username: viewer.username, staff }} staff={staff} />
    </div>
  );
}
