import "server-only";

/** The public contact address. Read when the site is built, so rebuild after changing it. */
export function contactEmail(): string | null {
  const address = process.env.CONTACT_EMAIL?.trim();
  return address && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address : null;
}
export const ISSUES = "https://github.com/vkakbk/seenzone/issues";
