import "server-only";

/** A copy of the site with no accounts, for previews without a database. */
export const browseOnly = () => process.env.SEENZONE_BROWSE_ONLY === "1";

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Run "npm run setup" first.`);
  return value;
}
