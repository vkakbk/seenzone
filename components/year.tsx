"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { hours, type Year } from "@/lib/year";
import { Icon } from "./icon";

/** Asks for the next batch until every title has been looked up. */
export function StillAdding({ left }: { left: number }) {
  const router = useRouter();
  useEffect(() => { const t = setTimeout(() => router.refresh(), 400); return () => clearTimeout(t); }, [left, router]);
  return <p role="status">Still adding up your hours and genres: {left} titles to go.</p>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const say = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

/** Films and episodes each get their own small chart, so 40 episodes don't flatten 4 films. */
export function Months({ months, what }: { months: Year["months"]; what: "films" | "episodes" }) {
  return <Columns caption={`${what === "films" ? "Films" : "Episodes"} each month`} bars={months.map((m, i) => ({ label: MONTHS[i][0], count: m[what], tip: `${MONTHS[i]}: ${say(m[what], what.slice(0, -1))}` }))} />;
}

/** Upright bars. The tallest has its number on it; the rest say theirs when you point at them. */
export function Columns({ caption, bars }: { caption: string; bars: { label: string; count: number; tip: string }[] }) {
  const most = Math.max(...bars.map((b) => b.count)), best = bars.findIndex((b) => b.count === most);
  if (!most) return null;
  return (
    <figure className="months">
      <figcaption>{caption}</figcaption>
      <ol style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }}>
        {bars.map(({ label, count, tip }, i) => (
          <li key={i} tabIndex={0} aria-label={tip} data-tip={tip} data-edge={i < 2 ? "left" : i > bars.length - 3 ? "right" : undefined}>
            <span className="column">{i === best && <b aria-hidden="true">{count}</b>}<span style={{ height: `${(count / most) * 100}%` }} /></span>
            <span aria-hidden="true">{label}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

const W = 1080, H = 1350;
const load = (src: string) => new Promise<HTMLImageElement | null>((done) => {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => done(img);
  img.onerror = () => done(null);
  img.src = src;
});

/** Draws the picture in the browser. Nothing about it is sent anywhere. */
async function draw(canvas: HTMLCanvasElement, name: string, year: number, y: Year) {
  const css = getComputedStyle(document.documentElement), body = getComputedStyle(document.body);
  // The picture is always the dark one, whichever look you use.
  const COLOURS: Record<string, string> = { "--bg": "#0b0e1a", "--ink": "#f5f6fb", "--soft": "#b3bbd3", "--pop": "#ffd91a" }, colour = (v: string) => COLOURS[v];
  const anton = css.getPropertyValue("--font-anton").trim(), text = body.fontFamily;
  await Promise.all([document.fonts.load(`100px ${anton}`), document.fonts.load(`700 40px ${text}`)]);
  // The page already has these posters, but a browser won't let its saved copies be drawn into a file. A slightly different address fetches ones that can.
  const posters = await Promise.all((y.best.length ? y.best : [y.last, y.first].filter((t) => t !== null)).filter((t) => t.poster).slice(0, 5).map((t) => load(`https://image.tmdb.org/t/p/w342${t.poster}?share`)));
  const g = canvas.getContext("2d")!;
  const write = (words: string, x: number, at: number, font: string, fill: string, width = W - x - 70) => { g.font = font; g.fillStyle = fill; g.fillText(words, x, at, width); };
  g.fillStyle = colour("--bg"); g.fillRect(0, 0, W, H);
  g.fillStyle = colour("--pop"); g.fillRect(0, 0, W, 330);
  write(`${name}'s`, 70, 105, `700 44px ${text}`, colour("--bg"));
  write(`${year} on screen`.toUpperCase(), 66, 270, `150px ${anton}`, colour("--bg"));
  const facts: [string, string][] = [[y.films.toLocaleString("en"), y.films === 1 ? "film" : "films"], [y.episodes.toLocaleString("en"), y.episodes === 1 ? "episode" : "episodes"], [Math.round(y.minutes / 60).toLocaleString("en"), "hours"]];
  facts.forEach(([n, label], i) => {
    write(n, 70 + i * 325, 510, `120px ${anton}`, colour("--ink"), 290);
    write(label, 72 + i * 325, 560, `600 36px ${text}`, colour("--soft"), 290);
  });
  let at = 660;
  const seen = posters.filter((p) => p !== null);
  if (seen.length) {
    write(y.best.length ? "Loved most" : "On the list", 70, at, `700 36px ${text}`, colour("--soft"));
    const w = 176, h = 264;
    seen.forEach((p, i) => { g.save(); g.beginPath(); g.roundRect(70 + i * (w + 15), at + 30, w, h, 12); g.clip(); g.drawImage(p, 70 + i * (w + 15), at + 30, w, h); g.restore(); });
    at += h + 105;
  }
  if (y.kinds.length) { write("Mostly", 70, at, `700 36px ${text}`, colour("--soft")); write(y.kinds.slice(0, 3).map((k) => k.name).join(", "), 70, at + 54, `700 48px ${text}`, colour("--ink")); at += 130; }
  if (y.makers.length && at < 1230) { write("Favourite director", 70, at, `700 36px ${text}`, colour("--soft")); write(y.makers[0].name, 70, at + 54, `700 48px ${text}`, colour("--ink")); }
  write("SEENZONE", 70, H - 48, `48px ${anton}`, colour("--pop"), 400);
  g.textAlign = "right"; write("Film data and posters from TMDB", W - 70, H - 52, `500 24px ${text}`, colour("--soft"), 500); g.textAlign = "left";
}

export function YearPicture({ name, year, sum }: { name: string; year: number; sum: Year }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<{ url: string; share: File | null } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let gone = false, url = "";
    void draw(canvas.current!, name, year, sum).then(() => canvas.current?.toBlob((blob) => {
      if (gone || !blob) return;
      url = URL.createObjectURL(blob);
      const picture = new File([blob], `seenzone-${year}.png`, { type: "image/png" });
      // Phones can hand the picture straight to another app, but only on secure pages.
      setFile({ url, share: navigator.canShare?.({ files: [picture] }) ? picture : null });
    }, "image/png")).catch(() => setError("The picture couldn't be made. Refresh the page to try again."));
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [name, year, sum]);
  return (
    <div className="year-picture">
      <canvas ref={canvas} width={W} height={H} role="img" aria-label={`A picture of ${name}'s ${year}: ${say(sum.films, "film")}, ${say(sum.episodes, "episode")}, ${hours(sum.minutes)}`} />
      <div>
        <h2>A picture to share</h2>
        <p>It has your username, the numbers and your top posters. It&apos;s made on your device, and only goes where you send it.</p>
        <p className="actions">
          {file ? <a className="button" href={file.url} download={`seenzone-${year}.png`}>Save picture</a> : <button type="button" className="button" disabled>Making it…</button>}
          {file?.share && <button type="button" className="button quiet" onClick={() => void navigator.share({ files: [file.share!] }).catch(() => {})}><Icon name="right" />Share</button>}
        </p>
        <p role="alert" className="error">{error}</p>
      </div>
    </div>
  );
}
