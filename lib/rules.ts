/** The community rules. The keys match the database. */
export const RULES = [
  ["abuse", "No abuse or hate", "Argue about the film, not the person. No slurs, no attacks on who someone is, no piling on."],
  ["threats", "No threats or personal details", "Don't threaten anyone, and don't post anyone's phone number, address or other private details."],
  ["spoiler", "Hide your spoilers", "In a review, hide the twists or mark the whole review. In a room, spoilers for that film or episode are fine. Spoilers for anything else aren't."],
  ["spam", "No spam", "No adverts, no repeated messages, no links that have nothing to do with the film."],
  ["piracy", "No piracy", "Don't post or ask for illegal copies or streams."],
  ["votes", "Vote honestly", "No organised voting, and no extra accounts to vote twice or get around a ban."],
  ["other", "Keep it legal and decent", "Nothing illegal and nothing sexual about anyone. If a moderator asks you to stop, stop."],
] as const;
export const ruleName = (key: string | null) => RULES.find(([k]) => k === key)?.[1] ?? "The rules";
export const LADDER = ["A warning", "Banned for 1 day", "Banned for 7 days", "Banned for good"];
