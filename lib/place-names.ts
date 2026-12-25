const names = new Intl.DisplayNames("en", { type: "region", fallback: "code" });
// TMDB still uses these for older films.
const GONE: Record<string, string> = { SU: "Soviet Union", XC: "Czechoslovakia", XG: "East Germany", YU: "Yugoslavia" };

export function countryName(code: string): string {
  if (GONE[code]) return GONE[code];
  try { return names.of(code) ?? code; } catch { return code; }
}
