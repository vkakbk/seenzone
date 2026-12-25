// Reads the export files people get from Letterboxd and IMDb. Runs in the browser, so the file itself is never uploaded.

export type Row = {
  key: string; name: string; year: number | null; imdb: string | null;
  want: boolean; rating: number | null; date: string | null; again?: string[]; // rating is out of 10, again is the other days it was watched
};
export type Parsed = { from: "Letterboxd" | "IMDb"; rows: Row[]; shows: string[] };

/** Handles quoted commas, quotes and line breaks. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { rows.at(-1)!.push(cell); cell = ""; }
    else if (c === "\n") { rows.at(-1)!.push(cell); cell = ""; rows.push([]); }
    else if (c !== "\r") cell += c;
  }
  rows.at(-1)!.push(cell);
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return head ? body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()]))) : [];
}

const yearOf = (v?: string) => (/^(18|19|20)\d\d$/.test(v ?? "") ? Number(v) : null);
const dateOf = (v?: string) => (/^\d{4}-\d\d-\d\d$/.test(v ?? "") && !Number.isNaN(Date.parse(v!)) ? v! : null);
const stars = (v: string | undefined, times: number) => { const n = Math.round(Number(v) * times); return v && n >= 1 && n <= 10 ? n : null; };

/** Files in the zip that aren't a list of what you've watched or want to. */
const SKIP = /(^|\/)(deleted|orphaned|likes|lists)\//i;

export function readExport(files: { name: string; text: string }[]): Parsed | null {
  const rows = new Map<string, Row>(), shows = new Set<string>();
  let from: Parsed["from"] | null = null;
  const add = (r: Row, diary = false) => {
    const old = rows.get(r.key);
    if (old && !old.want && diary && old.date && r.date && old.date !== r.date) {
      const days = [...new Set([old.date, ...(old.again ?? []), r.date])].sort();
      Object.assign(old, { date: days[0], again: days.slice(1, 101) });
    }
    // Seen beats want. The date you watched it beats the date you logged it, which is why diary.csv is read first.
    rows.set(r.key, !old ? r : { ...old, want: old.want && r.want, rating: old.rating ?? r.rating, date: old.want ? r.date : old.date ?? r.date });
  };
  const order = (n: string) => (/diary/i.test(n) ? 0 : /watchlist/i.test(n) ? 2 : 1);
  for (const f of [...files].filter((x) => !SKIP.test(x.name)).sort((a, b) => order(a.name) - order(b.name))) {
    const table = parseCsv(f.text);
    if (!table.length) continue;
    if ("Letterboxd URI" in table[0] && "Name" in table[0] && "Year" in table[0]) {
      from ??= "Letterboxd";
      const want = /watchlist/i.test(f.name);
      for (const t of table) {
        if (!t.Name) continue;
        const year = yearOf(t.Year);
        add({ key: `${t.Name.toLowerCase()}|${year}`, name: t.Name, year, imdb: null, want, rating: want ? null : stars(t.Rating, 2), date: want ? null : dateOf(t["Watched Date"]) ?? dateOf(t.Date) }, !want && !!dateOf(t["Watched Date"]));
      }
    } else if ("Const" in table[0]) {
      from ??= "IMDb";
      for (const t of table) {
        if (!/^tt\d{5,10}$/.test(t.Const)) continue;
        const kind = (t["Title Type"] ?? "").replace(/\s/g, "").toLowerCase(), name = t.Title || t.Const;
        if (/game|podcast|music/.test(kind)) continue;
        const rating = stars(t["Your Rating"], 1);
        // A rated show doesn't say which episodes were watched.
        if (rating && /series/.test(kind)) { shows.add(name); continue; }
        add({ key: t.Const, name, year: yearOf(t.Year), imdb: t.Const, want: rating === null, rating, date: rating ? dateOf(t["Date Rated"]) : null });
      }
    }
  }
  return from && { from, rows: [...rows.values()], shows: [...shows] };
}

/** Only what's needed to open an ordinary zip: find each file in the index at the end, then unpack it. */
export async function unzip(data: ArrayBuffer): Promise<{ name: string; text: string }[]> {
  const view = new DataView(data), bytes = new Uint8Array(data), out: { name: string; text: string }[] = [];
  let end = data.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  let at = view.getUint32(end + 16, true), left = 60_000_000;
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("not a zip");
    const how = view.getUint16(at + 10, true), packed = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true), nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), local = view.getUint32(at + 42, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!/\.csv$/i.test(name) || (left -= size) < 0) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = new Blob([bytes.slice(start, start + packed)]);
    if (how !== 0 && how !== 8) continue;
    out.push({ name, text: await new Response(how ? body.stream().pipeThrough(new DecompressionStream("deflate-raw")) : body.stream()).text() });
  }
  return out;
}
