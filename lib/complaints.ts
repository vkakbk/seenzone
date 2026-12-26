/** What a complaint can be about. The first three are answered within a day, the rest within a week, as in the database. */
export const KINDS = [
  ["private", "It shares something private about me"],
  ["harm", "It threatens or harasses me, or pretends to be me"],
  ["child", "It involves someone under 18"],
  ["copy", "It uses my work without permission"],
  ["law", "It's against the law in another way"],
  ["site", "Seenzone itself, or a decision it made"],
  ["other", "Something else"],
] as const;
export type Complaint = { kind: string; link: string | null; words: string; created_at: string; due_at: string; acted: boolean | null; answer: string | null; answered_at: string | null };
export type StaffComplaint = Complaint & { id: number; mark: string; name: string | null; email: string | null; answered_by: string | null };
export const kindName = (kind: string) => KINDS.find(([k]) => k === kind)?.[1] ?? "Something else";
export const isCode = (code: string) => /^[a-z0-9]{24}$/.test(code);
/** A short name for it, for people to quote. */
export const markOf = (code: string) => code.slice(0, 6).toUpperCase();
