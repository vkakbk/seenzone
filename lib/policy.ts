/** Page scripts can't read the sign-in cookies. On a real site they also only travel over https. */
export const cookieOptions = (database: string) => ({ httpOnly: true, sameSite: "lax" as const, path: "/", secure: database.startsWith("https:") });

/** Where the browser reaches the database for live chat. On this computer it's at 127.0.0.1, but a phone on the same Wi-Fi has to use this computer's address instead. */
export function chatOrigin(database: string, host: string | null): string {
  const url = new URL(database);
  if (["127.0.0.1", "localhost"].includes(url.hostname) && host && /^[\w.:[\]-]+$/.test(host)) url.hostname = new URL(`http://${host}`).hostname;
  return url.origin;
}

/** What a page may load and who may show it. Anything not listed is refused by the browser. */
export function policy(database: string | undefined, host: string | null, dev = false): string {
  const chat = database ? chatOrigin(database, host) : "";
  return Object.entries({
    "default-src": "'self'",
    // Pages are partly built ahead of time, so their inline scripts can't carry a one-off password.
    "script-src": `'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data: blob: https://image.tmdb.org",
    "connect-src": ["'self'", chat, chat.replace(/^http/, "ws"), dev && "ws:"].filter(Boolean).join(" "),
    "frame-src": "https://www.youtube-nocookie.com",
    "frame-ancestors": "'none'",
    "form-action": "'self'",
    "base-uri": "'none'",
    "object-src": "'none'",
  }).map(([k, v]) => `${k} ${v}`).join("; ");
}
