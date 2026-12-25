import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReadBell } from "@/components/bell";
import { Icon } from "@/components/icon";
import { When } from "@/components/when";
import { myBell, type Notice } from "@/lib/bell";
import { browseOnly } from "@/lib/env";
import { placeName } from "@/lib/place";
import { ruleName } from "@/lib/rules";
import { coverSpoilers } from "@/lib/spoilers";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Notifications" };

const where = (n: Notice) => placeName({ title: n.title ?? "", season_number: n.season, episode_number: n.episode });
const reviewOf = (n: Notice) => (n.season === null ? n.title : `${n.title}, season ${n.season}`);

function describe(n: Notice): { icon: "calendar" | "chat" | "check" | "flag" | "person" | "list"; href: string; text: React.ReactNode } {
  switch (n.kind) {
    case "reply": return { icon: "chat", href: `/room/${n.room_id}`, text: <><b>{n.who}</b> replied to you in <b>{where(n)}</b></> };
    case "mention": return { icon: "chat", href: `/room/${n.room_id}`, text: <><b>{n.who}</b> mentioned you in <b>{where(n)}</b></> };
    case "review_reply": return { icon: "chat", href: `/review/${n.room_id}`, text: <><b>{n.who}</b> replied to your review of <b>{reviewOf(n)}</b></> };
    case "room": return { icon: "chat", href: `/room/${n.room_id}`, text: <>The room you asked for is open: <b>{where(n)}</b></> };
    case "review_ok": return { icon: "check", href: "/account", text: <>A moderator checked your review of <b>{reviewOf(n)}</b>, and it&apos;s up</> };
    case "review_removed": return { icon: "flag", href: "/account", text: <>A moderator removed your review of <b>{reviewOf(n)}</b></> };
    case "follow": return { icon: "person", href: `/user/${n.who}`, text: <><b>{n.who}</b> started following you</> };
    case "match_ask": return { icon: "list", href: `/user/${n.who}/together`, text: <><b>{n.who}</b> wants to pick something to watch with you</> };
    case "match_yes": return { icon: "list", href: `/user/${n.who}/together`, text: <><b>{n.who}</b> said yes to picking together</> };
    case "night": return { icon: "calendar", href: `/room/${n.room_id}`, text: <>Room night: <b>{where(n)}</b>, <When at={n.words!} only="time" /></> };
    case "night_new": return { icon: "calendar", href: `/room/${n.room_id}`, text: <>A room night is planned for a room you asked for: <b>{where(n)}</b>, <When at={n.words!} weekday /></> };
    case "night_off": return { icon: "calendar", href: "/rooms", text: <>The room night for <b>{where(n)}</b> on <When at={n.words!} weekday /> was called off</> };
    case "taste_ask": return { icon: "person", href: `/user/${n.who}/taste`, text: <><b>{n.who}</b> wants to compare taste with you</> };
    case "taste_yes": return { icon: "person", href: `/user/${n.who}/taste`, text: <><b>{n.who}</b> said yes to comparing taste</> };
    case "star_new": return { icon: "calendar", href: `/${n.words}/${n.room_id}`, text: <><b>{n.who}</b> has something new coming: <b>{n.title}</b></> };
    case "star_out": return { icon: "calendar", href: `/${n.words}/${n.room_id}`, text: <><b>{n.title}</b> with <b>{n.who}</b> is out</> };
    case "list_ok": return { icon: "check", href: "/seen?show=lists", text: <>A moderator checked your list <b>{n.title}</b>, and it&apos;s up</> };
    case "list_invite": return { icon: "list", href: `/list/${n.room_id}`, text: <><b>{n.who}</b> invited you to add to their list <b>{n.title}</b></> };
    case "list_join": return { icon: "list", href: `/list/${n.room_id}`, text: <><b>{n.who}</b> joined your list <b>{n.title}</b></> };
    case "list_removed": return { icon: "flag", href: "/account", text: <>A moderator removed your list <b>{n.title}</b></> };
    case "strike": return { icon: "flag", href: "/account", text: <>You got a strike: <b>{ruleName(n.words)}</b></> };
    case "appeal_yes": return { icon: "check", href: "/account", text: <>Your appeal was accepted, and the {n.words} was undone</> };
    case "appeal_no": return { icon: "flag", href: "/account", text: <>Your appeal about a {n.words} was turned down</> };
  }
}

export default async function NotificationsPage() {
  if (browseOnly()) redirect("/");
  if (!(await getViewer())) redirect("/signin?next=/notifications");
  const list = await myBell();
  const newest = list.filter((n) => n.unread).map((n) => n.at).sort().at(-1);
  return (
    <div className="wrap">
      <h1>Notifications</h1>
      {newest && <ReadBell until={newest} />}
      {!list.length && <><p>Nothing yet. You&apos;ll hear here when someone replies to you or follows you, when a room you asked for opens, and when someone you follow has something new.</p><p><Link className="button quiet" href="/rooms">See the rooms</Link></p></>}
      <ul className="notes">
        {list.map((n, i) => {
          const d = describe(n);
          return (
            <li key={`${n.kind}-${n.at}-${i}`}>
              <Link href={d.href} data-new={n.unread}>
                <span className="note-icon"><Icon name={d.icon} size={20} /></span>
                <span>
                  <span>{n.unread && <span className="sr">New: </span>}{d.text}</span>
                  {(n.kind === "reply" || n.kind === "mention" || n.kind === "review_reply") && n.words && <span className="note-words">{coverSpoilers(n.words)}</span>}
                  <span className="hint"><When at={n.at} /></span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
