import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { safeNext } from "@/lib/filters";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Join" };

export default async function Page({ searchParams }: PageProps<"/join">) {
  const next = safeNext((await searchParams).next);
  if (browseOnly()) redirect("/");
  if (await getViewer()) redirect(next);
  return <div className="wrap"><AuthForm mode="join" next={next} /></div>;
}
