import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ListForm } from "@/components/list-form";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "New list" };

export default async function NewListPage() {
  if (browseOnly()) redirect("/");
  if (!(await getViewer())) redirect("/signin?next=/list/new");
  return <div className="wrap"><h1>New list</h1><ListForm /></div>;
}
