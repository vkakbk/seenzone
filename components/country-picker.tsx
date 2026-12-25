"use client";
import { useTransition } from "react";
import { setCountry } from "@/app/actions";
import type { Option } from "@/lib/tmdb";

export function CountryPicker({ value, options }: { value: string; options: Option[] }) {
  const [busy, start] = useTransition();
  return (
    <label className="country">
      <span className="sr">Your country</span>
      <select key={value} defaultValue={value} aria-busy={busy} onChange={(e) => { const to = e.target.value; start(() => setCountry(to)); }}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
