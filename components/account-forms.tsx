"use client";
import { useState } from "react";
import { askEmailChange, changeUsername, confirmEmailChange, deleteAccount } from "@/app/account-actions";
import { ActForm } from "./act-form";
import { When } from "./when";

export function UsernameForm({ username, from }: { username: string; from: string | null }) {
  if (from) return <p className="hint">You can change it again on <When at={from} />.</p>;
  return (
    <ActForm act={changeUsername} className="inline-form">
      <label><b>New username</b><input name="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
      <button className="button">Change username</button>
      <p className="hint">3 to 20 letters, numbers or underscores. You can change it once every 30 days, and we hold {username} for you until then.</p>
    </ActForm>
  );
}

export function EmailForm({ pending }: { pending: string | null }) {
  const [sent, setSent] = useState(pending ?? "");
  const ask = async (form: FormData) => {
    const r = await askEmailChange(form);
    if (!r.error) setSent(String(form.get("email")).trim().toLowerCase());
    return r;
  };
  const confirm = async (form: FormData) => {
    const r = await confirmEmailChange(form);
    if (!r.error) setSent("");
    return r;
  };
  return (
    <>
      <ActForm act={ask} className="inline-form">
        <label><b>New email</b><input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
        <button className="button">Send codes</button>
      </ActForm>
      {/* Stays mounted, so "Email changed" can still be read. */}
      <ActForm act={confirm} className="inline-form">
        {sent && <>
          <input type="hidden" name="email" value={sent} />
          <label><b>Code from your current inbox</b><input name="old" inputMode="numeric" autoComplete="off" maxLength={9} required /></label>
          <label><b>Code sent to {sent}</b><input name="new" inputMode="numeric" autoComplete="off" maxLength={9} required /></label>
          <button className="button">Confirm new email</button>
        </>}
      </ActForm>
    </>
  );
}

export function DeleteForm({ username }: { username: string }) {
  return (
    <details>
      <summary>Delete my account</summary>
      <p>This removes your email address, your list, and every rating, review, vote and chat message. It can&apos;t be undone, and we can&apos;t get any of it back.</p>
      <ActForm act={deleteAccount} className="inline-form">
        <label><b>Type {username} to confirm</b><input name="username" required maxLength={20} autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
        <button className="button danger">Delete everything</button>
      </ActForm>
    </details>
  );
}
