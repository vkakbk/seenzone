import "server-only";

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Run "npm run setup" first.`);
  return value;
}
