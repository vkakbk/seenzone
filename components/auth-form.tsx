"use client";
import Link from "next/link";
import { useActionState } from "react";
import { authenticate, type AuthState } from "@/app/actions";

export function AuthForm({ mode, next, invite }: { mode: "join" | "signin"; next: string; invite?: { needed: boolean; code: string } }) {
  const [state, action, busy] = useActionState<AuthState, FormData>(authenticate, { step: "email" });
  const other = `?next=${encodeURIComponent(next)}`;

  if (state.step === "code") {
    return (
      <form action={action} className="auth" key="code">
        <h1>Check your email</h1>
        <p>If <b>{state.email}</b> can {mode === "join" ? "join" : "sign in"}, an 8-digit code is on its way.</p>
        <input type="hidden" name="email" value={state.email} />
        <input type="hidden" name="next" value={next} />
        <label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={11} autoFocus /></label>
        <p role="alert" className="error">{state.error}</p>
        <div className="row">
          <button className="button big" name="intent" value="verify" disabled={busy}>{busy ? "Checking…" : mode === "join" ? "Join" : "Sign in"}</button>
          <button className="plain" name="intent" value="restart" disabled={busy}>Use another email or get a new code</button>
        </div>
      </form>
    );
  }
  return (
    <form action={action} className="auth" key="email">
      <h1>{mode === "join" ? "Join Seenzone" : "Sign in"}</h1>
      <p>No password. We email you a code instead.</p>
      <label>Email<input name="email" type="email" required autoComplete="email" maxLength={254} defaultValue={state.email} /></label>
      {mode === "join" && (
        <>
          <label>Username<input name="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" autoComplete="username" autoCapitalize="none" defaultValue={state.username} aria-describedby="uh" />
            <small id="uh">3 to 20 letters, numbers or underscores</small></label>
          {invite && (invite.needed || invite.code) && <label>Invite code<input name="invite" required={invite.needed} maxLength={20} autoCapitalize="characters" autoComplete="off" defaultValue={state.invite ?? invite.code} />{invite.needed && <small>Seenzone is invite only for now</small>}</label>}
          <label className="check"><input name="adult" type="checkbox" required /> I&apos;m 18 or older</label>
          <p>By joining you agree to <Link href="/rules">the rules</Link> and <Link href="/terms">the terms</Link>. <Link href="/privacy">What we keep about you</Link></p>
        </>
      )}
      <p role="alert" className="error">{state.error}</p>
      <button className="button big" name="intent" value={mode} disabled={busy}>{busy ? "Sending…" : "Email me a code"}</button>
      <p>{mode === "join" ? <>Already joined? <Link href={`/signin${other}`}>Sign in</Link></> : <>New here? <Link href={`/join${other}`}>Join Seenzone</Link></>}</p>
    </form>
  );
}
