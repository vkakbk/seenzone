import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { safeNext } from "@/lib/filters";
import { browseOnly } from "@/lib/env";
import { inviteRequired } from "@/lib/people";
import { share } from "@/lib/share";
import { getViewer } from "@/lib/supabase";

export async function generateMetadata({ searchParams }: PageProps<"/join">): Promise<Metadata> {
  return (await searchParams).invite ? { ...share("You're invited to Seenzone", "Track what you've seen, write one honest review, and talk it over with people who've just seen it too."), title: { absolute: "You're invited to Seenzone" } } : { title: "Join" };
}

export default async function Page({ searchParams }: PageProps<"/join">) {
  const query = await searchParams;
  const next = safeNext(query.next);
  if (browseOnly()) redirect("/");
  if (await getViewer()) redirect(next);
  const invite = { needed: await inviteRequired(), code: String(query.invite ?? "").slice(0, 20) };
  return <div className="wrap"><p className="promise">Track what you&apos;ve seen, write one honest review, and talk it over with people who&apos;ve just seen it too.</p><AuthForm mode="join" next={next} invite={invite} /></div>;
}
