import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: pub, SUPABASE_SECRET_KEY: secret } = process.env;
assert.match(url ?? "", /127\.0\.0\.1|localhost/, "These tests only run against a local database");
const make = (key) => createClient(url, key, { auth: { persistSession: false } });
export const admin = make(secret);
export const visitor = () => make(pub);
export const tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
export const ok = ({ data, error }) => { assert.equal(error, null); return data; };
export const fails = async (call, message) => assert.equal((await call).error?.message, message);
const days = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

/** An account. With signIn, also a client acting as them. */
export async function person(name, { age = 30, signIn = true } = {}) {
  const email = `${name}_${tag}@example.com`;
  const { user } = ok(await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { username: `${name}_${tag}`.slice(0, 20), adult_confirmed: true } }));
  if (age) ok(await admin.from("profiles").update({ created_at: days(age) }).eq("id", user.id));
  if (!signIn) return { id: user.id, email };
  const { properties } = ok(await admin.auth.admin.generateLink({ type: "magiclink", email }));
  const db = visitor();
  ok(await db.auth.verifyOtp({ email, token: properties.email_otp, type: "email" }));
  return { id: user.id, email, db };
}
