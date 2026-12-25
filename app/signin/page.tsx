import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { safeNext } from "@/lib/filters";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Sign in" };

export default async function Page({ searchParams }: PageProps<"/signin">) {
  const next = safeNext((await searchParams).next);
  if (await getViewer()) redirect(next);
  return <div className="wrap"><AuthForm mode="signin" next={next} /></div>;
}
