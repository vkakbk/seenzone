// What a problem report may say. It never holds email addresses, internet addresses, codes, keys or anything people typed.
const HIDE: [RegExp, string][] = [
  [/\b(sb_(secret|publishable)_\S+|eyJ[\w-]+\.[\w.-]+|Bearer\s+\S+)/gi, "[key]"],
  [/[^\s@"'<>()=,;:]+@[^\s@"'<>()=,;]+\.[a-z]{2,}/gi, "[email]"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]"],
  [/\b\d{1,3}(\.\d{1,3}){3}\b/g, "[address]"],
  [/\b(?=[0-9a-f:]*[0-9a-f])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{1,4}\b/gi, "[address]"],
  [/=\([^)]*\)/g, "=(hidden)"], // Postgres quotes the row it didn't like
  [/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, "$1"],
  [/\b\d{5,}\b/g, "[number]"],
];

export function scrub(text: string, most = 500): string {
  return HIDE.reduce((t, [find, put]) => t.replace(find, put), text.slice(0, 4000)).replace(/\s+/g, " ").trim().slice(0, most) || "No message";
}

/** What an error says, whether it's a real Error or the plain object the database client gives back. */
export function wordsOf(error: unknown): string {
  if (typeof error !== "object" || error === null) return scrub(String(error));
  const { message, code, cause } = error as { message?: unknown; code?: unknown; cause?: { code?: unknown; message?: unknown } };
  const said = scrub([message ?? "Unknown error", cause && `because ${cause.code ?? cause.message}`].filter(Boolean).join(" "), 460);
  return typeof code === "string" && /^\w{2,30}$/.test(code) ? `${said} (${code})` : said;
}

/** A page's address without its search words, and with numbers and names taken out, so one broken page is one problem. */
export function placeOf(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/^\/(user|join|mod\/people)\/[^/]+/, "/$1/[name]").replace(/^\/complaint\/[^/]+/, "/complaint/[code]").replace(/\/\d+/g, "/[id]");
  return scrub(clean, 200);
}

/** Moving on, going back or losing signal isn't a fault, and neither is "not found" or a redirect. Nor is a request another site made up, or one from a tab left open since an older version. */
export function isNoise(error: unknown): boolean {
  const { name, message, code, digest } = (error ?? {}) as { name?: string; message?: string; code?: string; digest?: string };
  return name === "AbortError" || name === "ResponseAborted" || code === "ECONNRESET" || message === "aborted" || /^(Invalid Server Actions request|Failed to find Server Action)/.test(String(message)) || String(digest ?? "").startsWith("NEXT_");
}
