// No fetching here, so it can be tested on its own. The database has the same rule in private.notice_mentions().
const NAME = /(?<![\p{L}\p{N}_@.])@([\p{L}\p{N}_]{3,20})(?![\p{L}\p{N}_])/gu;

/** Splits a message at the names in it. Only names in `known` count, so "@ 9pm" and strangers stay plain text. */
export function splitMentions(body: string, known: Set<string>): { text: string; name?: string }[] {
  const parts: { text: string; name?: string }[] = [];
  let at = 0;
  for (const m of body.matchAll(NAME)) {
    const name = m[1].toLowerCase();
    if (!known.has(name)) continue;
    if (m.index > at) parts.push({ text: body.slice(at, m.index) });
    parts.push({ text: m[0], name });
    at = m.index + m[0].length;
  }
  if (at < body.length) parts.push({ text: body.slice(at) });
  return parts;
}

/** The half-typed name just before the cursor: "hello @an" gives { from: 6, start: "an" }. */
export function typingName(text: string, cursor: number): { from: number; start: string } | null {
  const m = /(?<![\p{L}\p{N}_@.])@([\p{L}\p{N}_]{0,20})$/u.exec(text.slice(0, cursor));
  return m && { from: m.index, start: m[1].toLowerCase() };
}
