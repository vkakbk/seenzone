import { bare } from "./clean.ts";
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

// Swearing is welcome here. Slurs wait for a moderator.
const SLURS = new Set(["abeed", "africoon", "arabush", "boonga", "chingchong", "chink", "fag", "kike", "nigger", "retard", "tranny"]);

const slurs = new RegExpMatcher({
  ...englishDataset.removePhrasesIf((p) => !SLURS.has(p.metadata?.originalWord ?? "")).build(),
  ...englishRecommendedTransformers,
});

const THREAT = /\bkys\b|\bkill (yo)?ur ?sel(f|ves)\b/i;
// Endings that also turn up after a missing space ("loved it.to me") only count with a slash.
const LINK = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|net|org|xyz|info|site|online)\b|\b[a-z0-9-]+\.(to|me|in|co|tv|io|cc|ru|gg|ly)\/\S/i;
const CONTACT = /\S+@\S+\.\S+|\+\d[\d\s-]{8,}/;

/** Why a review should wait for a moderator, or null if it can go straight up. */
export function holdReason(written: string): string | null {
  const text = bare(written);
  if (slurs.hasMatch(text.replace(/\bretardants?\b/gi, ""))) return "Possible slur";
  if (THREAT.test(text)) return "Possible threat or harassment";
  if (CONTACT.test(text)) return "Contact details";
  if (LINK.test(text)) return "Link";
  return null;
}
