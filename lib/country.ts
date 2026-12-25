import "server-only";
import { cookies, headers } from "next/headers";

/** Where the visitor is: what they picked, else what the host says, else India. */
export async function myCountry(): Promise<string> {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  return [jar.get("country")?.value, head.get("x-vercel-ip-country")].find((c) => c && /^[A-Z]{2}$/.test(c)) ?? "IN";
}
