"use client";
import { useId, useSyncExternalStore } from "react";
import type { Look } from "@/lib/look";

const CHANGED = "look-changed";
const now = (): Look => { const l = document.documentElement.dataset.look; return l === "light" || l === "auto" ? l : "dark"; };
const watch = (run: () => void) => {
  const other = matchMedia("(prefers-color-scheme: light)");
  // Another tab changed it, or the phone did
  const stored = (e: StorageEvent) => { if (e.key === "look") { document.documentElement.dataset.look = e.newValue ?? "dark"; paint(); run(); } };
  window.addEventListener(CHANGED, run); window.addEventListener("storage", stored); other.addEventListener("change", paint);
  paint();
  return () => { window.removeEventListener(CHANGED, run); window.removeEventListener("storage", stored); other.removeEventListener("change", paint); };
};
/** The bar around the page on a phone follows along. */
function paint() {
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.body).backgroundColor);
}

function choose(next: Look) {
  document.documentElement.dataset.look = next;
  try { localStorage.setItem("look", next); } catch { /* private window: it lasts until the page is closed */ }
  window.dispatchEvent(new Event(CHANGED));
  paint();
}

export function LookPicker() {
  const look = useSyncExternalStore(watch, now, () => "dark" as const), name = useId();
  return (
    <fieldset className="look">
      <legend>Look</legend>
      {([["dark", "Dark"], ["light", "Light"], ["auto", "Match device"]] as const).map(([key, label]) => (
        <label key={key}><input type="radio" className="sr" name={name} checked={look === key} onChange={() => choose(key)} />{label}</label>
      ))}
    </fieldset>
  );
}
