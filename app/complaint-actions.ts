"use server";
import { randomInt } from "node:crypto";
import { redirect } from "next/navigation";
import { clean } from "@/lib/clean";
import { KINDS } from "@/lib/complaints";
import { browseOnly } from "@/lib/env";
import { alertAdmins, report } from "@/lib/report";
import { adminClient } from "@/lib/supabase";
import { visitorMay } from "@/lib/visitor";

export type ComplaintState = { error?: string; kind?: string; link?: string; words?: string; name?: string; email?: string };

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"; // none that look alike

/** Anyone can send one, signed in or not. It gets a private page of its own, which is where the answer goes. */
export async function complain(_: ComplaintState, form: FormData): Promise<ComplaintState> {
  const text = (name: string) => clean(form.get(name));
  const state = { kind: text("kind"), link: text("link"), words: text("words"), name: text("name"), email: text("email") };
  const wrong = (error: string) => ({ ...state, error });
  if (browseOnly()) return wrong("This is a preview, so complaints can't be sent from here.");
  if (!KINDS.some(([k]) => k === state.kind)) return wrong("Choose what it's about.");
  if (state.words.length < 10) return wrong("Tell us a little more about what's wrong.");
  if (state.words.length > 3000) return wrong("That's too long. Keep it under 3,000 characters.");
  if (state.link.length > 300 || state.name.length > 100) return wrong("The page address or your name is too long.");
  if (state.email && (state.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email))) return wrong("That email address doesn't look right. You can also leave it empty.");
  if (!(await visitorMay(["complaint"]))) return wrong("That's five complaints from here today. Email us instead, or try again tomorrow.");
  const code = Array.from({ length: 24 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  const { data: tell, error } = await adminClient().rpc("file_complaint", { p_code: code, p_kind: state.kind, p_link: state.link, p_words: state.words, p_name: state.name, p_email: state.email });
  if (error) {
    report("file_complaint failed", error);
    return wrong("That didn't send. Try again, or email us.");
  }
  if (tell) await alertAdmins("a complaint came in. See Moderate, Complaints.");
  redirect(`/complaint/${code}`);
}
