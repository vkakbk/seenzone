// Stands in for TMDB during browser tests. Made-up titles only.
import { createServer } from "node:http";

const film = (id, title, extra = {}) => ({ id, title, media_type: "movie", poster_path: null, release_date: "2026-11-20", vote_average: 7.8, vote_count: 900, ...extra });
const show = { id: 50, name: "Harbour Nights", media_type: "tv", poster_path: null, first_air_date: "2024-02-01", vote_average: 8.2, vote_count: 400 };
const films = [film(1, "The Last Local Train"), film(2, "Monsoon Heist"), film(3, "Quiet Orbit"), film(4, "Not Out Yet", { release_date: "2099-01-01", vote_count: 0 })];
const genre = { id: 53, name: "Thriller" };
const more = { overview: "A driver finds out who is on the night train.", original_language: "te", origin_country: ["IN"], genres: [genre], 
  homepage: "https://www.netflix.com/title/1",
  videos: { results: [
    { site: "YouTube", type: "Trailer", key: "fanmade001", name: "Fan trailer", official: false, iso_639_1: "te", published_at: "2026-12-01" },
    { site: "YouTube", type: "Trailer", key: "official01", name: "Official trailer", official: true, iso_639_1: "te", published_at: "2026-10-01" },
  ] },
  "watch/providers": { results: { IN: { link: "https://www.themoviedb.org/movie/1/watch?locale=IN", flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: null }], rent: [{ provider_id: 2, provider_name: "Apple TV Store", logo_path: null }] } } },
  recommendations: { results: [] },
};
// 30 cast and 25 crew, one of them doing two jobs
const cast = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: i ? `Actor ${i + 1}` : "Asha Rao", profile_path: null, character: i ? `Passenger ${i}` : "Driver" }));
const crew = [{ id: 100, name: "V. Kumar", job: "Director", department: "Directing", profile_path: null }, ...Array.from({ length: 24 }, (_, i) => ({ id: 101 + i, name: `Crew ${i + 1}`, job: "Sound Mixer", department: "Sound", profile_path: null })), { id: 101, name: "Crew 1", job: "Foley", department: "Sound", profile_path: null }];
const credits = { cast, crew };
const aggregate = { cast: cast.map(({ character, ...p }) => ({ ...p, roles: [{ character }], total_episode_count: 4 })), crew: crew.map(({ job, ...p }) => ({ ...p, jobs: [{ job }], total_episode_count: 4 })) };
const page = (results) => ({ page: 1, total_pages: 37, total_results: results.length, results });

let dropped = false;
const alerts = []; // what would have gone to somebody's phone
createServer((req, res) => {
  req.url = req.url.replace(/^\/run\d+/, "") || "/";
  if (req.url.startsWith("/movie/3?") && !dropped) { dropped = true; req.socket.destroy(); return; }
  const url = new URL(req.url, "http://x"), p = url.pathname, q = url.searchParams;
  const id = Number(p.split("/")[2]);
  let body;
  if (p === "/alert") { let said = ""; req.on("data", (d) => { said += d; }).on("end", () => { alerts.push(said); res.end(); }); return; }
  if (p === "/alerts") return res.end(JSON.stringify(alerts));
  if (req.headers.authorization !== "Bearer test") { res.writeHead(401).end("{}"); return; }
  if (p.startsWith("/watch/providers/")) body = { results: [{ provider_id: 8, provider_name: "Netflix", logo_path: null, display_priorities: { IN: 1 } }, { provider_id: 119, provider_name: "Amazon Prime Video", logo_path: null, display_priorities: { IN: 2 } }, { provider_id: 2, provider_name: "Apple TV Store", logo_path: null, display_priorities: { IN: 0 } }] };
  else if (p === "/discover/movie" && q.get("with_watch_providers") === "119") body = page([]);
  else if (p === "/discover/movie" && q.get("with_runtime.lte") === "90") body = page([films[2]]);
  else if (p === "/discover/movie") body = page(q.get("region") === "IN" ? [films[1]] : q.get("with_genres") === "99" ? [] : films);
  else if (p === "/discover/tv") body = page([show]);
  else if (p === "/trending/movie/week") body = page(films);
  else if (p === "/trending/tv/week") body = page([show]);
  else if (p === "/trending/all/day") body = page([films[1], show, films[0]]);
  else if (p === "/search/multi") body = page([...films, show, { id: 9, name: "Train Person", media_type: "person", profile_path: null, known_for_department: "Acting", known_for: [films[0]] }, { id: 66, name: "Adult Train", media_type: "person", adult: true }].filter((x) => (x.title ?? x.name).toLowerCase().includes(q.get("query").toLowerCase())));
  else if (p === "/search/movie") body = page(films.filter((f) => f.title.toLowerCase().includes(q.get("query").toLowerCase()) && (!q.has("year") || f.release_date.startsWith(q.get("year")))));
  else if (p.startsWith("/find/")) body = { movie_results: p.endsWith("tt0000002") ? [films[1]] : [], tv_results: [], tv_episode_results: p.endsWith("tt0000050") ? [{ show_id: 50, season_number: 1, episode_number: 2, air_date: "2024-02-01" }] : [] };
  else if (p.startsWith("/genre/")) body = { genres: [genre, { id: 99, name: "Western" }] };
  else if (p === "/configuration/languages") body = [["en", "English"], ["te", "Telugu"], ["hi", "Hindi"]].map(([a, b]) => ({ iso_639_1: a, english_name: b }));
  else if (p === "/configuration/countries") body = [["IN", "India"], ["US", "United States of America"]].map(([a, b]) => ({ iso_3166_1: a, english_name: b }));
  else if (/^\/movie\/\d+$/.test(p) && films[id - 1]) body = { ...films[id - 1], ...more, credits, runtime: 128, ...([1, 3, 4].includes(id) && { belongs_to_collection: { id: 700, name: "The Night Train Collection" } }), ...(id === 2 && { recommendations: page([films[0], films[2]]) }) };
  else if (p === "/collection/700") body = { id: 700, name: "The Night Train Collection", overview: "Three films about one line.", parts: [films[3], { ...films[0], release_date: "2026-11-20" }, { ...films[2], release_date: "2020-05-01" }] };
  else if (p === "/person/9") body = { id: 9, name: "Train Person", known_for_department: "Acting", biography: "First part.\n\nSecond part.", birthday: "1980-06-15", deathday: null, place_of_birth: "Hyderabad, India", profile_path: null,
    combined_credits: { cast: [{ ...films[0], character: "Driver", genre_ids: [] }, { ...films[1], character: "Guard", genre_ids: [] }, { ...show, character: "Sailor" }, { ...films[2], character: "Self" }], crew: [{ ...films[0], job: "Director", department: "Directing" }, { ...films[0], job: "Producer", department: "Production" }] } };
  else if (p === "/person/10") body = { id: 10, name: "Meera Sen", known_for_department: "Directing", biography: "", birthday: null, deathday: null, place_of_birth: null, profile_path: null, combined_credits: { cast: [], crew: [{ ...films[3], job: "Director", department: "Directing" }, { ...films[1], release_date: "2019-01-01", job: "Director", department: "Directing" }] } };
  // Any big number is a film of its own, so chat tests start with a fresh room every run.
  else if (/^\/movie\/[5-9]\d{8}$/.test(p)) body = { ...film(id, `Night Bus ${id}`), ...more, credits, runtime: 100, backdrop_path: "/none.jpg" };
  else if (p === "/movie/5000") { res.writeHead(500); return res.end(); }
  else if (p === "/tv/50") body = { ...show, ...more, episode_run_time: [], last_episode_to_air: { runtime: 48 }, aggregate_credits: aggregate, seasons: [{ season_number: 1, name: "Season 1", episode_count: 3 }, { season_number: 2, name: "Season 2", episode_count: 1 }] };
  else if (/^\/tv\/50\/season\/[12]$/.test(p)) body = { episodes: (p.endsWith("1") ? [1, 2, 3] : [1]).map((n) => ({ episode_number: n, name: `Part ${n}`, overview: `The secret of part ${n} is the lighthouse.`, air_date: n === 3 ? "2099-01-01" : "2024-02-01", runtime: 48 })) };
  res.writeHead(body ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(body ?? {}));
}).listen(3199, "127.0.0.1");
