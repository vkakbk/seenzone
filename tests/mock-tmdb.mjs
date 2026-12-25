// Stands in for TMDB during browser tests. Made-up titles only.
import { createServer } from "node:http";

const film = (id, title, extra = {}) => ({ id, title, media_type: "movie", poster_path: null, release_date: "2026-11-20", vote_average: 7.8, vote_count: 900, ...extra });
const show = { id: 50, name: "Harbour Nights", media_type: "tv", poster_path: null, first_air_date: "2024-02-01", vote_average: 8.2, vote_count: 400 };
const films = [film(1, "The Last Local Train"), film(2, "Monsoon Heist"), film(3, "Quiet Orbit"), film(4, "Not Out Yet", { release_date: "2099-01-01", vote_count: 0 })];
const genre = { id: 53, name: "Thriller" };
const more = { overview: "A driver finds out who is on the night train.", original_language: "te", origin_country: ["IN"], genres: [genre], credits: { cast: [{ id: 1, name: "Asha Rao", character: "Driver" }], crew: [{ name: "V. Kumar", job: "Director" }] } };
const page = (results) => ({ page: 1, total_pages: 37, total_results: results.length, results });

let dropped = false;
createServer((req, res) => {
  if (req.url.startsWith("/movie/3?") && !dropped) { dropped = true; req.socket.destroy(); return; }
  const url = new URL(req.url, "http://x"), p = url.pathname, q = url.searchParams;
  const id = Number(p.split("/")[2]);
  let body;
  if (req.headers.authorization !== "Bearer test") { res.writeHead(401).end("{}"); return; }
  if (p === "/discover/movie") body = page(q.get("region") === "IN" ? [films[1]] : q.get("with_genres") === "99" ? [] : films);
  else if (p === "/discover/tv") body = page([show]);
  else if (p === "/search/multi") body = page([...films, show, { id: 9, name: "Train Person", media_type: "person" }].filter((x) => (x.title ?? x.name).toLowerCase().includes(q.get("query").toLowerCase())));
  else if (p.startsWith("/genre/")) body = { genres: [genre, { id: 99, name: "Western" }] };
  else if (p === "/configuration/languages") body = [["en", "English"], ["te", "Telugu"], ["hi", "Hindi"]].map(([a, b]) => ({ iso_639_1: a, english_name: b }));
  else if (p === "/configuration/countries") body = [["IN", "India"], ["US", "United States of America"]].map(([a, b]) => ({ iso_3166_1: a, english_name: b }));
  else if (/^\/movie\/\d+$/.test(p) && films[id - 1]) body = { ...films[id - 1], ...more, runtime: 128 };
  // Any big number is a film of its own, so chat tests start with a fresh room every run.
  else if (/^\/movie\/[5-9]\d{8}$/.test(p)) body = { ...film(id, `Night Bus ${id}`), ...more, runtime: 100 };
  else if (p === "/tv/50") body = { ...show, ...more, seasons: [{ season_number: 1, name: "Season 1", episode_count: 3 }, { season_number: 2, name: "Season 2", episode_count: 1 }] };
  else if (/^\/tv\/50\/season\/[12]$/.test(p)) body = { episodes: (p.endsWith("1") ? [1, 2, 3] : [1]).map((n) => ({ episode_number: n, name: `Part ${n}`, overview: `The secret of part ${n} is the lighthouse.`, air_date: n === 3 ? "2099-01-01" : "2024-02-01", runtime: 48 })) };
  res.writeHead(body ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(body ?? {}));
}).listen(3199, "127.0.0.1");
