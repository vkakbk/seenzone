// Characters nobody can see, or that flip the direction of the text around them. Used to post blanks, dodge the word filter or fake what a line says.
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb]/g;
// Needed by emoji and by Indian and Persian scripts, but nothing on their own.
const JOINERS = /[\u200c\u200d\ufe00-\ufe0f]/g;
/** Letters buried under a tower of accents spill over the lines above. Real scripts never need this many. */
const TOWER = /(\p{M}{4})\p{M}+/gu;

/** Tidies something a person wrote, before it's checked and saved. */
export function clean(v: unknown): string {
  const text = String(v ?? "").replace(/\r\n?/g, "\n").replace(HIDDEN, "").replace(TOWER, "$1").replace(/\n{3,}/g, "\n\n").trim();
  return text.replace(JOINERS, "").trim() ? text : "";
}
/** The same words with nothing left to hide behind, for the word filter. */
export const bare = (text: string) => text.replace(HIDDEN, "").replace(JOINERS, "").normalize("NFKC");
