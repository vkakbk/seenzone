export type RawPerson = {
  id: number; name: string; profile_path: string | null;
  character?: string; roles?: { character: string }[]; total_episode_count?: number;
  job?: string; jobs?: { job: string }[]; department?: string;
};
export type Person = { id: number; name: string; photo: string | null; role: string; episodes: number | null };
export type Department = { name: string; people: Person[] };

const ORDER = ["Directing", "Writing", "Production", "Camera", "Editing", "Sound", "Art", "Costume & Make-Up", "Visual Effects", "Lighting", "Crew"];
// The names people look for come first in their department.
const HEADS = ["Director", "Screenplay", "Writer", "Producer", "Director of Photography", "Editor", "Original Music Composer", "Production Designer", "Costume Design"];
const heads = (p: Person) => (p.role.split(", ").some((r) => HEADS.includes(r)) ? 0 : 1);
const rank = (d: string) => (ORDER.indexOf(d) + 1 || ORDER.length + 1);

/** Everyone, once each, with all their roles together. */
function merge(people: RawPerson[], rolesOf: (p: RawPerson) => string[]): Person[] {
  const found = new Map<number, { person: RawPerson; roles: Set<string> }>();
  for (const p of people) {
    const entry = found.get(p.id) ?? { person: p, roles: new Set<string>() };
    rolesOf(p).filter(Boolean).forEach((r) => entry.roles.add(r));
    found.set(p.id, entry);
  }
  return [...found.values()].map(({ person: p, roles }) => ({
    id: p.id, name: p.name, photo: p.profile_path, role: [...roles].join(", "), episodes: p.total_episode_count ?? null,
  }));
}

export const castOf = (cast: RawPerson[]) => merge(cast, (p) => p.roles?.map((r) => r.character) ?? [p.character ?? ""]);

export function crewOf(crew: RawPerson[]): Department[] {
  const names = [...new Set(crew.map((c) => c.department || "Crew"))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "en"));
  return names.map((name) => ({
    name, people: merge(crew.filter((c) => (c.department || "Crew") === name), (p) => p.jobs?.map((j) => j.job) ?? [p.job ?? ""]).sort((a, b) => heads(a) - heads(b)),
  }));
}
