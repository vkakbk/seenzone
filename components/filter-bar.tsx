"use client";
import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icon";
import { LENGTHS, type Filters, type MediaType } from "@/lib/filters";
import type { FilterOptions, Option } from "@/lib/tmdb";

const COMMON_LANGUAGES = ["en", "te", "hi", "ta", "ml", "ko", "ja", "es", "fr"];
const COMMON_COUNTRIES = ["IN", "US", "GB", "KR", "JP", "FR", "ES"];

function Choice({ name, label, any, options, common = [], value, onChange, disabled }: {
  name: string; label: string; any?: string; options: Option[]; common?: string[]; value?: string;
  onChange?: (v: string) => void; disabled?: boolean;
}) {
  const top = common.flatMap((c) => options.find((o) => o.value === c) ?? []);
  const draw = (list: Option[]) => list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);
  return (
    <label className="choice">
      <span>{label}</span>
      <select name={name} defaultValue={value ?? ""} disabled={disabled} onChange={(e) => onChange?.(e.target.value)}>
        {any && <option value="">{any}</option>}
        {top.length ? <><optgroup label="Common">{draw(top)}</optgroup><optgroup label="All">{draw(options.filter((o) => !common.includes(o.value)))}</optgroup></> : draw(options)}
      </select>
    </label>
  );
}

export function FilterBar({ filters, options, thisYear, services, place, mine, signedIn }: { filters: Filters; options: FilterOptions; thisYear: number; services: Option[]; place: string; mine: boolean; signedIn: boolean }) {
  const [type, setType] = useState<MediaType>(filters.type);
  const [region, setRegion] = useState(filters.region ?? "");
  const kind = region ? "movie" : type;
  const years = Array.from({ length: thisYear - 1899 }, (_, i) => String(thisYear - i)).map((y) => ({ value: y, label: y }));

  const on = [filters.region, filters.country, filters.language, filters.genre, filters.rating, filters.year, filters.on, filters.time, filters.hide].filter(Boolean).length + (filters.sort === "hot" ? 0 : 1);

  return (
    <details className="filters">
    <summary className="button quiet"><Icon name="filter" />Filters{on > 0 && <b className="badge">{on}<span className="sr"> on</span></b>}</summary>
    <Form action="/browse" aria-label="Filters">
      <div className="choices">
        <Choice name="region" label="In cinemas in" any="Anywhere" options={options.countries} common={COMMON_COUNTRIES} value={region} onChange={setRegion} />
        <Choice name="sort" label="Show first" options={[{ value: "hot", label: "Hot" }, { value: "latest", label: "Latest" }, { value: "top", label: "Top rated" }]} value={filters.sort} />
        <Choice key={`type-${!!region}`} name="type" label="Films or TV" options={[{ value: "movie", label: "Films" }, { value: "tv", label: "TV shows" }]} value={kind} onChange={(v) => setType(v as MediaType)} disabled={!!region} />
        <Choice name="country" label="Made in" any="Any country" options={options.countries} common={COMMON_COUNTRIES} value={filters.country} />
        <Choice name="language" label="Language" any="Any language" options={options.languages} common={COMMON_LANGUAGES} value={filters.language} />
        <Choice key={`genre-${kind}`} name="genre" label="Genre" any="Any genre" options={options.genres[kind]} value={kind === filters.type ? filters.genre : ""} />
        <Choice name="rating" label="Rating" any="Any rating" options={[9, 8, 7, 6, 5].map((r) => ({ value: String(r), label: `${r} and up` }))} value={filters.rating} />
        <Choice key={`year-${!!region}`} name="year" label="Year" any="Any year" options={years} value={filters.year} disabled={!!region} />
        <Choice key={`on-${!!region}`} name="on" label={`Streaming in ${place}`} any="Any service" options={[...(mine ? [{ value: "mine", label: "My services" }] : []), ...services]} value={filters.on === "mine" && !mine ? "" : filters.on} disabled={!!region} />
        <Choice key={`time-${kind}`} name="time" label={kind === "tv" ? "Episode length" : "Length"} any="Any length" options={LENGTHS[kind]} value={kind === filters.type ? filters.time : ""} />
      </div>
      {signedIn && <label className="check"><input type="checkbox" name="hide" value="seen" defaultChecked={filters.hide} />Hide what I&apos;ve seen</label>}
      {region && <p className="hint">Showing films released in cinemas there in the last 60 days, so year, TV and streaming are off.</p>}
      <div className="row"><button className="button">Show results</button><Link className="button quiet" href="/browse">Clear filters</Link></div>
    </Form>
    </details>
  );
}
