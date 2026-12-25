import type { Stand, Together } from "@/lib/follows";
import { ActButton } from "./act-button";
import { FollowButton } from "./follow-button";

/** Something two people do together, before both have said yes to it. */
export function AskFriend({ name, stand, state, asked, yes, blocked, ask, end }: {
  name: string; stand: Stand; state: Together | null; asked: string; yes: string; blocked: string;
  ask: (name: string) => Promise<{ error?: string }>; end: (name: string) => Promise<{ error?: string }>;
}) {
  if (stand.blocked) return <p>{blocked}</p>;
  if (state === "asks_me") return (
    <>
      <p><b>{name} {asked}</b></p>
      <div className="row"><ActButton className="button" act={ask.bind(null, name)}>{yes}</ActButton><ActButton act={end.bind(null, name)}>No thanks</ActButton></div>
      <p className="hint part">They won&apos;t be told if you say no.</p>
    </>
  );
  if (state === "asked") return <><p role="status"><b>You&apos;ve asked. It starts when {name} says yes.</b></p><p className="row"><ActButton act={end.bind(null, name)}>Take it back</ActButton></p></>;
  if (stand.following && stand.follows_me) return <p className="row"><ActButton className="button" act={ask.bind(null, name)}>Ask {name}</ActButton></p>;
  return (
    <>
      <p>This works once you follow each other. {stand.following ? `${name} doesn't follow you yet.` : stand.follows_me ? `${name} follows you already.` : ""}</p>
      {!stand.following && <p className="row"><FollowButton name={name} on={false} /></p>}
    </>
  );
}
