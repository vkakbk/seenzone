"use client";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { matchTitles, saveTitles, type Added, type Match, type Pick } from "@/app/import-actions";
import { readExport, unzip, type Parsed, type Row } from "@/lib/import-file";
import { Poster } from "./poster";

const MOST = 5000;
type Found = { row: Row; match: Extract<Match, { sure: boolean }> };
type Step =
  | { at: "pick"; error?: string }
  | { at: "matching"; done: number; of: number }
  | { at: "check"; from: string; sure: Found[]; unsure: Found[]; missing: Row[]; early: Row[]; shows: string[]; cut: boolean }
  | { at: "saving"; done: number; of: number }
  | { at: "done"; added: Added };

const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const films = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "title" : "titles"}`;

async function open(files: File[]): Promise<Parsed | null> {
  const all: { name: string; text: string }[] = [];
  for (const f of files) {
    if (f.size > 30_000_000) throw new Error("big");
    const start = new Uint8Array(await f.slice(0, 2).arrayBuffer());
    if (start[0] === 0x50 && start[1] === 0x4b) all.push(...(await unzip(await f.arrayBuffer())));
    else all.push({ name: f.name, text: await f.text() });
  }
  return readExport(all);
}

function Item({ f, on, flip }: { f: Found; on: boolean; flip: () => void }) {
  const { title } = f.match, { row } = f;
  const facts = [title.episode !== null && `Season ${title.season}, episode ${title.episode}`, row.want ? "Want to watch" : "Seen", !row.want && title.type === "movie" && row.rating && `${row.rating}/10`, !f.match.sure && `Your file says ${row.name}${row.year ? ` (${row.year})` : ""}`];
  return (
    <li>
      <label className="check">
        <input type="checkbox" checked={on} onChange={flip} />
        <Poster path={title.poster} name={title.name} size={342} />
        <span><b>{title.name}</b>{title.year ? ` (${title.year})` : ""}<span className="hint">{facts.filter(Boolean).join(", ")}</span></span>
      </label>
    </li>
  );
}

export function ImportForm() {
  const [step, setStep] = useState<Step>({ at: "pick" });
  const [off, setOff] = useState<Set<string>>(new Set()); // rows that won't be saved
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // Say where we are now, for people who can't see the page change.
  useEffect(() => { if (step.at === "check" || step.at === "done") heading.current?.focus(); }, [step.at]);
  const flip = (keys: string[], out: boolean) => setOff((old) => { const next = new Set(old); keys.forEach((k) => (out ? next.add(k) : next.delete(k))); return next; });

  const start = async (files: File[]) => {
    if (!files.length) return;
    const file = await open(files).catch(() => null);
    if (!file) return setStep({ at: "pick", error: "That isn't a Letterboxd or IMDb export. Choose the .zip from Letterboxd, or the .csv from IMDb." });
    if (!file.rows.length) return setStep({ at: "pick", error: "There are no films in that file." });
    const rows = file.rows.slice(0, MOST), found: Match[] = [];
    setStep({ at: "matching", done: 0, of: rows.length });
    for (const part of chunks(rows, 25)) {
      const ask = () => matchTitles(part).catch(() => ({ error: "The connection dropped. Choose the file again to carry on." }) as Awaited<ReturnType<typeof matchTitles>>);
      let r = await ask();
      if (r.matches?.every((m) => !m.title && m.down)) r = await ask(); // TMDB may only have blinked
      if (!r.matches) return setStep({ at: "pick", error: r.error });
      found.push(...r.matches);
      setStep({ at: "matching", done: found.length, of: rows.length });
    }
    const by = new Map(rows.map((r) => [r.key, r]));
    const hits = found.flatMap((m): Found[] => (m.title ? [{ row: by.get(m.key)!, match: m }] : []));
    // A film that isn't out can go on the want list, but nobody can have seen it.
    const early = hits.filter((h) => !h.row.want && !h.match.title.out), usable = hits.filter((h) => !early.includes(h));
    // An IMDb rating for a whole show is left out earlier. Shows that slip through as "seen" can't be saved either.
    const whole = usable.filter((h) => !h.row.want && h.match.title.type === "tv" && h.match.title.episode === null);
    const rest = usable.filter((h) => !whole.includes(h)), unsure = rest.filter((h) => !h.match.sure);
    setOff(new Set(unsure.map((h) => h.row.key)));
    setStep({
      at: "check", from: file.from, sure: rest.filter((h) => h.match.sure), unsure, early: early.map((h) => h.row), missing: found.filter((m) => !m.title).map((m) => by.get(m.key)!),
      shows: [...file.shows, ...whole.map((h) => h.row.name)], cut: file.rows.length > MOST,
    });
  };

  const save = async (list: Found[]) => {
    setError("");
    const parts = chunks(list, 100), added: Added = { seen: 0, rated: 0, wanted: 0 }, back = step;
    setStep({ at: "saving", done: 0, of: list.length });
    for (const [i, part] of parts.entries()) {
      const picks: Pick[] = part.map(({ row, match }) => ({ title: match.title, seal: match.seal, want: row.want, rating: row.rating, date: row.date, again: row.again }));
      const r = await saveTitles(picks, i === parts.length - 1).catch(() => ({ error: "The connection dropped. Press Add again to carry on: nothing is added twice." }) as Awaited<ReturnType<typeof saveTitles>>);
      if (!r.added) { setError(r.error ?? ""); return setStep(back); }
      for (const k of ["seen", "rated", "wanted"] as const) added[k] += r.added[k];
      setStep({ at: "saving", done: Math.min((i + 1) * 100, list.length), of: list.length });
    }
    setStep({ at: "done", added });
  };

  // On a slow phone someone can choose a file before this page has finished starting up.
  const early = useRef<HTMLInputElement>(null), begin = useEffectEvent(() => void start([...(early.current?.files ?? [])]));
  useEffect(() => begin(), []);

  if (step.at === "pick") return (
    <>
      <p>Your seen list, star ratings and want list can come with you from Letterboxd or IMDb. You check the matches before anything is saved, and nothing already on your list is changed.</p>
      <div className="drop" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void start([...e.dataTransfer.files]); }}>
        <label className="button">Choose your file<input ref={early} type="file" className="sr" accept=".zip,.csv,text/csv,application/zip" multiple onChange={(e) => { void start([...(e.target.files ?? [])]); }} /></label>
        <p className="hint">Or drop it here. The file stays on your device: only titles, years, ratings and dates are sent.</p>
        <p role="alert" className="error">{step.error}</p>
      </div>
      <h2 className="small">Where to find it</h2>
      <dl className="rules">
        <div><dt>Letterboxd</dt><dd>On their website, open Settings, then Data, and press Export your data. You get a .zip file. Choose it as it is.</dd></div>
        <div><dt>IMDb</dt><dd>On their website, open Your ratings and press Export. Do the same on your watchlist. When the .csv files are ready, choose them here, one or both.</dd></div>
      </dl>
    </>
  );
  if (step.at === "matching" || step.at === "saving") return (
    <>
      <p role="status">{step.at === "matching" ? "Finding your titles" : "Adding them to your list"}: {step.done.toLocaleString("en")} of {step.of.toLocaleString("en")}. Keep this page open.</p>
      <progress className="bar" value={step.done} max={step.of} aria-label={step.at === "matching" ? "Titles found" : "Titles added"} />
    </>
  );
  if (step.at === "done") return (
    <>
      <h2 ref={heading} tabIndex={-1}>All done</h2>
      <p>Added {films(step.added.seen)} to your seen list, {step.added.rated.toLocaleString("en")} {step.added.rated === 1 ? "rating" : "ratings"}, and {films(step.added.wanted)} to your want list. Anything you already had was left as it was.</p>
      <p className="actions"><Link className="button" href="/seen">See your list</Link><Link className="button quiet" href="/seen?show=for-you">See what we&apos;d suggest</Link></p>
    </>
  );

  const all = [...step.sure, ...step.unsure], chosen = all.filter((f) => !off.has(f.row.key));
  const allOn = step.unsure.every((f) => !off.has(f.row.key));
  return (
    <>
      <h2 ref={heading} tabIndex={-1}>Check your {step.from} list</h2>
      {step.cut && <p>Your file is very long, so this is the first {MOST.toLocaleString("en")}. Bring the rest in as a second file.</p>}
      {step.unsure.length > 0 && (
        <section className="part">
          <h3>Are these right? {step.unsure.length}</h3>
          <p>The name or year is a bit different. Tick the ones that match.</p>
          <p><button type="button" className="plain" onClick={() => flip(step.unsure.map((f) => f.row.key), allOn)}>{allOn ? "Untick them all" : "Tick them all"}</button></p>
          <ul className="import-list" tabIndex={0} aria-label="Not sure about these">{step.unsure.map((f) => <Item key={f.row.key} f={f} on={!off.has(f.row.key)} flip={() => flip([f.row.key], !off.has(f.row.key))} />)}</ul>
        </section>
      )}
      {step.sure.length > 0 && (
        <section className="part">
          <h3>Found {films(step.sure.length)}</h3>
          <p>Untick anything you don&apos;t want.</p>
          <ul className="import-list" tabIndex={0} aria-label="Found">{step.sure.map((f) => <Item key={f.row.key} f={f} on={!off.has(f.row.key)} flip={() => flip([f.row.key], !off.has(f.row.key))} />)}</ul>
        </section>
      )}
      {([["We couldn't find these", "Search for them by hand if you'd like them on your list.", step.missing.map((r) => `${r.name}${r.year ? ` (${r.year})` : ""}`)],
        ["Not out yet", "You can mark these once they're released.", step.early.map((r) => r.name)],
        ["Shows you rated", "Your file doesn't say which episodes you've seen, so mark those on each show's page.", step.shows]] as const).filter(([, , names]) => names.length).map(([title, why, names]) => (
        <details key={title} className="part">
          <summary>{title}: {names.length}</summary>
          <p>{why}</p>
          <ul className="import-list" tabIndex={0} aria-label={title}>{names.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      ))}
      <p role="alert" className="error">{error}</p>
      <p className="actions part">
        <button type="button" className="button" disabled={!chosen.length} onClick={() => void save(chosen)}>Add {films(chosen.length)}</button>
        <button type="button" className="button quiet" onClick={() => setStep({ at: "pick" })}>Choose another file</button>
      </p>
    </>
  );
}
