import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { parseCsv, readExport, unzip } from "../lib/import-file.ts";
import { bestMatch } from "../lib/match.ts";
import { rank, todays } from "../lib/suggest.ts";

test("csv: quotes, commas and line breaks inside a cell", () => {
  assert.deepEqual(parseCsv('\uFEFFName,Year\r\n"Me, ""You"" and\nThem",2001\r\n\r\nUp,2009'), [{ Name: 'Me, "You" and\nThem', Year: "2001" }, { Name: "Up", Year: "2009" }]);
  assert.deepEqual(parseCsv(""), []);
});

const L = "Date,Name,Year,Letterboxd URI";
test("letterboxd: files are joined, the day watched wins, seen beats want", () => {
  const out = readExport([
    { name: "watchlist.csv", text: `${L}\n2025-01-01,Up,2009,x\n2025-01-01,Dune,2021,x` },
    { name: "watched.csv", text: `${L}\n2024-05-05,Up,2009,x\n2024-05-05,Heat,1995,x` },
    { name: "ratings.csv", text: `${L},Rating\n2024-05-06,Up,2009,x,4.5\n2024-05-06,Heat,1995,x,0.5` },
    { name: "diary.csv", text: `${L},Rating,Rewatch,Tags,Watched Date\n2024-05-05,Up,2009,y,4.5,,,2024-05-01` },
    { name: "deleted/diary.csv", text: `${L}\n2024-05-05,Gone,2000,x` },
    { name: "likes/films.csv", text: `${L}\n2024-05-05,Liked,2000,x` },
    { name: "profile.csv", text: "Username,Bio\nme,hi" },
  ])!;
  assert.equal(out.from, "Letterboxd");
  assert.deepEqual(out.rows.map((r) => [r.name, r.want, r.rating, r.date]), [["Up", false, 9, "2024-05-01"], ["Heat", false, 1, "2024-05-05"], ["Dune", true, null, null]]);
  const twice = readExport([{ name: "diary.csv", text: `${L},Rating,Rewatch,Tags,Watched Date\n2024-05-05,Up,2009,y,4.5,Yes,,2024-05-01\n2024-05-05,Up,2009,y,,Yes,,2020-01-02\n2024-05-05,Up,2009,y,,Yes,,2024-05-01` }, { name: "watched.csv", text: `${L}\n2019-05-05,Up,2009,x` }])!;
  assert.deepEqual(twice.rows.map((r) => [r.rating, r.date, r.again]), [[9, "2020-01-02", ["2024-05-01"]]]);
});

test("imdb: ratings, watchlist, whole shows set aside, games left out", () => {
  const H = "Const,Your Rating,Date Rated,Title,URL,Title Type,Year";
  const out = readExport([
    { name: "ratings.csv", text: `${H}\ntt0083658,9,2024-02-03,Blade Runner,u,Movie,1982\ntt0903747,10,2024-02-03,Breaking Bad,u,TV Series,2008\ntt0959621,8,2024-02-03,Pilot,u,TV Episode,2008\ntt1111111,8,2024-02-03,Game,u,Video Game,2008\nnonsense,8,,X,u,Movie,2000` },
    { name: "watchlist.csv", text: `Position,Const,Created,Title,Title Type,Year,Your Rating,Date Rated\n1,tt1160419,2024-01-01,Dune,Movie,2021,,\n2,tt0083658,2024-01-01,Blade Runner,Movie,1982,9,2024-02-03` },
  ])!;
  assert.deepEqual(out.shows, ["Breaking Bad"]);
  assert.deepEqual(out.rows.map((r) => [r.imdb, r.want, r.rating]), [["tt0083658", false, 9], ["tt0959621", false, 8], ["tt1160419", true, null]]);
  assert.equal(readExport([{ name: "a.csv", text: "a,b\n1,2" }]), null);
});

test("unzip: packed and unpacked files, only the csv ones", async () => {
  const parts: Buffer[] = [], index: Buffer[] = [];
  let at = 0;
  for (const [name, text, how] of [["a.csv", "x,y\n".repeat(50), 8], ["lists/b.csv", "plain", 0], ["c.txt", "no", 0]] as const) {
    const raw = Buffer.from(text), body = how ? deflateRawSync(raw) : raw, n = Buffer.from(name);
    const local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(how, 8); local.writeUInt32LE(crc32(raw), 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(how, 10); entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(local, n, body); index.push(entry, n); at += 30 + n.length + body.length;
  }
  const end = Buffer.alloc(22), list = Buffer.concat(index);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(3, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  const zip = Uint8Array.from(Buffer.concat([...parts, list, end])).buffer;
  assert.deepEqual(await unzip(zip), [{ name: "a.csv", text: "x,y\n".repeat(50) }, { name: "lists/b.csv", text: "plain" }]);
  await assert.rejects(unzip(new ArrayBuffer(40)));
});

test("matching: accents and punctuation don't matter, a different year does", () => {
  const f = (title: string, y: string, original_title = title) => ({ title, original_title, release_date: y && `${y}-01-01` });
  assert.deepEqual(bestMatch("Amelie", 2001, [f("Amelie 2", "2001"), f("Amélie", "2002")]), { hit: f("Amélie", "2002"), sure: true });
  assert.equal(bestMatch("RRR (Rise)", 2022, [f("RRR", "2022")])!.sure, false);
  assert.equal(bestMatch("Dune", 1984, [f("Dune", "2021")])!.sure, false);
  assert.equal(bestMatch("Dune", 2021, [f("Dune", "1984"), f("Dune", "2021")])!.hit.release_date, "2021-01-01");
  assert.equal(bestMatch("Dune", null, [f("Dune", "2021")])!.sure, false);
  assert.equal(bestMatch("Xyz", 1950, [f("Dune", "2021")]), null);
  assert.equal(bestMatch("Seven Samurai", 1954, [f("七人の侍", "1954", "Seven Samurai")])!.sure, true);
});

test("suggestions: shared picks first, known ones left out, each says why", () => {
  const c = (id: number, rating = 7) => ({ type: "movie" as const, id, name: `F${id}`, poster: null, backdrop: null, year: 2000, rating });
  const out = rank([{ name: "A", weight: 3, similar: [c(1), c(2), c(3)] }, { name: "B", weight: 2, similar: [c(3), c(4)] }], new Set(["movie:1"]), 10);
  assert.deepEqual(out.map((x) => [x.id, x.note]), [[3, "Because of A and B"], [2, "Because of A"], [4, "Because of B"]]);
  assert.equal(todays(["a", "b"], new Date("2026-01-01T01:00Z")), todays(["a", "b"], new Date("2026-01-01T23:00Z")));
});

test("a year adds up: shows count once, repeats and gaps are handled", async () => {
  const { addUp, hours } = await import("../lib/year.ts");
  const row = (id: number, month: number, x = {}) => ({ type: "movie" as const, id, name: `F${id}`, poster: null, year: 2000, month, times: 1, first: `2026-${String(month).padStart(2, "0")}-01`, minutes: 100, kinds: ["Drama"], makers: ["Ann"], known: true, rating: null, ...x });
  const y = addUp([row(1, 3, { rating: 9 }), row(2, 1, { minutes: 200, kinds: ["Drama", "War"], makers: ["Bo"] }), row(3, 3, { minutes: null }),
    row(9, 1, { type: "tv", times: 4, minutes: 50, makers: ["Cy"], rating: 6 }), row(9, 2, { type: "tv", times: 2, minutes: 50, makers: ["Cy"], rating: 6 })]);
  assert.deepEqual([y.films, y.shows, y.episodes, y.minutes, y.average], [3, 1, 6, 600, 7.5]);
  assert.deepEqual(y.months.slice(0, 3), [{ films: 1, episodes: 4 }, { films: 0, episodes: 2 }, { films: 2, episodes: 0 }]);
  assert.deepEqual([y.kinds, y.makers], [[{ name: "Drama", count: 4 }, { name: "War", count: 1 }], [{ name: "Ann", count: 2 }]]);
  assert.deepEqual([y.first?.id, y.longest?.id, y.best.map((b) => b.id)], [2, 2, [1, 9]]);
  assert.deepEqual([hours(45), hours(61), hours(600)], ["45 minutes", "1 hour", "10 hours"]);
  assert.equal(addUp([]).longest, null);
});
