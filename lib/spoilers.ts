export type Piece = { text: string; spoiler: boolean };

/** Splits text on Reddit-style marks: "He dies >!in the tunnel!<." */
export function splitSpoilers(text: string): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(/>!([\s\S]+?)!</g)) {
    if (m.index > at) pieces.push({ text: text.slice(at, m.index), spoiler: false });
    pieces.push({ text: m[1].trim(), spoiler: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), spoiler: false });
  return pieces;
}

/** For quotes and previews, which may be cut off before the closing mark. */
export const coverSpoilers = (text: string) => text.replace(/>![\s\S]*?(!<|$)/g, "[spoiler]");

export const withoutMarks = (text: string) => splitSpoilers(text).map((p) => p.text).join("");
