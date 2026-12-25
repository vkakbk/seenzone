import type { Metadata } from "next";
import Link from "next/link";
import { LADDER, RULES } from "@/lib/rules";

export const metadata: Metadata = { title: "Rules" };

export default function RulesPage() {
  return (
    <div className="wrap prose">
      <h1>The rules</h1>
      <p>You need to be 18 or older to join. After that, it&apos;s these.</p>
      <dl className="rules">{RULES.map(([key, name, more]) => <div key={key}><dt>{name}</dt><dd>{more}</dd></div>)}</dl>
      <h2 className="small">If you break one</h2>
      <p>A moderator can remove what you posted, mute you in the rooms, or give you a strike. A strike counts for 90 days, and they add up:</p>
      <ol className="ladder">{LADDER.map((step) => <li key={step}>{step}</li>)}</ol>
      <p>Something serious, like a threat, can mean a ban straight away.</p>
      <h2 className="small">If we got it wrong</h2>
      <p>You can appeal each strike, ban, removed review or removed list once, from <Link href="/account">your account page</Link>. You can do that even while you&apos;re banned. A different moderator looks at it whenever there is one, and you&apos;ll get the answer on the same page.</p>
    </div>
  );
}
