import Image from "next/image";
import type { Option } from "@/lib/tmdb";
import { watchGroups, type RawPlace } from "@/lib/watch";
import { CountryPicker } from "./country-picker";

export function WhereToWatch({ places, homepage, country, countries }: { places: Record<string, RawPlace>; homepage: string | null; country: string; countries: Option[] }) {
  const groups = watchGroups(places[country], homepage);
  return (
    <section className="panel watch">
      <div className="head"><h2>Where to watch</h2><CountryPicker value={country} options={countries} /></div>
      {groups.map((g) => (
        <div key={g.label}>
          <h3>{g.label}</h3>
          <ul>
            {g.services.map((s) => (
              <li key={s.id}>
                <a href={s.href} target="_blank" rel="noopener">
                  {s.logo && <Image src={`https://image.tmdb.org/t/p/w92${s.logo}`} alt="" width={40} height={40} unoptimized loading="lazy" />}
                  {s.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!groups.length && <p>No streaming, rental or purchase options are listed for this country yet.</p>}
      {homepage && <p><a className="button quiet small" href={homepage} target="_blank" rel="noopener">Official site</a></p>}
      {groups.length > 0 && <p className="hint">Watch options come from <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a>, through TMDB.</p>}
    </section>
  );
}
