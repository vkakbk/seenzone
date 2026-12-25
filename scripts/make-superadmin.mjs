// Usage: npm run make-superadmin -- <username>
import { createClient } from "@supabase/supabase-js";

const username = process.argv[2]?.toLowerCase();
if (!username) throw new Error("Give a username: npm run make-superadmin -- yourname");
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data, error } = await db.from("profiles").update({ role: "superadmin" }).eq("username", username).select("username");
if (error) throw error;
if (!data.length) throw new Error(`No account called ${username}. Join on the site first.`);
console.log(`${username} is now a superadmin.`);
