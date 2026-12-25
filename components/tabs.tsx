"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./icon";

const TABS = [["/", "home", "Home"], ["/search", "search", "Search"], ["/rooms", "chat", "Rooms"], ["/seen", "list", "My list"]] as const;

/** The bar along the bottom on phones. */
export function Tabs({ news, browseOnly }: { news: number; browseOnly: boolean }) {
  const path = usePathname();
  return (
    <nav className="tabs" aria-label="Sections">
      {TABS.filter(([to]) => !browseOnly || to === "/" || to === "/search").map(([to, icon, label]) => (
        <Link key={to} href={to} aria-current={path === to ? "page" : undefined}>
          <Icon name={icon} size={22} />
          <span>{label}{to === "/rooms" && news > 0 && <b className="badge"><span className="sr">, </span>{news}<span className="sr"> just opened</span></b>}</span>
        </Link>
      ))}
    </nav>
  );
}
