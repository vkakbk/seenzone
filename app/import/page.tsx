import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ImportForm } from "@/components/import-form";
import { browseOnly } from "@/lib/env";
import { getViewer } from "@/lib/supabase";

export const metadata: Metadata = { title: "Bring in your history" };

export default async function ImportPage() {
  if (browseOnly()) redirect("/");
  if (!(await getViewer())) redirect("/signin?next=/import");
  return (
    <div className="wrap">
      <h1>Bring in your history</h1>
      <ImportForm />
    </div>
  );
}
