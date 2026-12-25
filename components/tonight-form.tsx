"use client";
import Form from "next/form";
import Image from "next/image";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import type { MediaType } from "@/lib/filters";
import type { StreamingService } from "@/lib/tmdb";
import { MOODS, TIMES, type Ask } from "@/lib/tonight";
import { CountryPicker } from "./country-picker";

function Go() {
  const { pending } = useFormStatus();
  return <button className="button big" disabled={pending}>{pending ? "Looking…" : "Find me something"}</button>;
}

function Chips({ legend, name, value, options }: { legend: string; name: string; value: string; options: { value: string; name: string }[] }) {
  return (
    <fieldset className="chips">
      <legend>{legend}</legend>
      <div>{options.map((o) => <label key={o.value}><input type="radio" className="sr" name={name} value={o.value} defaultChecked={o.value === value} />{o.name}</label>)}</div>
    </fieldset>
  );
}

export function TonightForm({ ask, services, country, countries }: { ask: Ask; services: StreamingService[]; country: string; countries: { value: string; label: string }[] }) {
  const [type, setType] = useState<MediaType>(ask.type);
  const same = type === ask.type;
  // Remembered in this browser only, so it's already filled in next time and works in "Browse" too.
  const remember = (form: HTMLFormElement) => { document.cookie = `services=${new FormData(form).getAll("on").join(".")}; max-age=31536000; path=/; samesite=lax`; };
  return (
    <Form action="/tonight" className="tonight-form" onSubmit={(e) => remember(e.currentTarget)}>
      <input type="hidden" name="go" value="1" />
      <fieldset className="chips">
        <legend>What are you after?</legend>
        <div>{([["movie", "A film"], ["tv", "A show"]] as const).map(([v, label]) => <label key={v}><input type="radio" className="sr" name="type" value={v} checked={type === v} onChange={() => setType(v)} />{label}</label>)}</div>
      </fieldset>
      <Chips key={`mood-${type}`} legend="What are you in the mood for?" name="mood" value={same ? ask.mood : ""} options={[{ value: "", name: "Anything good" }, ...MOODS.filter((m) => m[type].length).map((m) => ({ value: m.key, name: m.name }))]} />
      <Chips key={`time-${type}`} legend={type === "tv" ? "How long for one episode?" : "How long have you got?"} name="time" value={same && ask.minutes ? String(ask.minutes) : ""} options={[{ value: "", name: "All night" }, ...TIMES[type]]} />
      <fieldset className="chips services">
        <legend>Which services do you have?</legend>
        <p className="hint">Leave them all off to look everywhere.</p>
        <div>{services.map((s) => (
          <label key={s.id}><input type="checkbox" className="sr" name="on" value={s.id} defaultChecked={ask.services.includes(s.id)} />
            {s.logo && <Image src={`https://image.tmdb.org/t/p/w92${s.logo}`} alt="" width={28} height={28} unoptimized loading="lazy" />}{s.name}</label>
        ))}</div>
      </fieldset>
      <div className="row"><Go /><span className="row">In <CountryPicker value={country} options={countries} /></span></div>
    </Form>
  );
}
