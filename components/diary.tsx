import Link from "next/link";
import { episodesText, monthDays, monthText, stepMonth, weekdayText } from "@/lib/dates";
import { myDiary, type DiaryRow } from "@/lib/diary";
import { Score } from "./icon";
import { Poster } from "./poster";

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MOST = 40; // someone who brought in a file can have hundreds on one day
const at = (month: string) => `/seen?show=diary&m=${month}`;

function Entry({ row: r }: { row: DiaryRow }) {
  const href = r.type === "movie" ? `/movie/${r.id}` : `/tv/${r.id}?season=${r.season}`;
  return (
    <li>
      <Link href={href} tabIndex={-1} aria-hidden="true"><Poster path={r.poster} name={r.name} size={342} /></Link>
      <div>
        <h4><Link href={href}>{r.name}</Link></h4>
        <p className="meta">
          {r.type === "movie" ? <span>{r.year ?? "No date"}</span> : <span>{r.season ? `Season ${r.season}` : "Specials"}, {episodesText(r.episodes ?? [])}</span>}
          <Score value={r.rating} />
          {r.again && <span>Watched again</span>}
        </p>
      </div>
    </li>
  );
}

/** A month of what you watched: a calendar on top, then the days written out. */
export async function Diary({ month, now, latest }: { month: string; now: string; latest: string }) {
  const { first, undated, rows } = await myDiary(month);
  const days = Map.groupBy(rows, (r) => r.day), { blanks, days: all } = monthDays(month);
  const back = !!first && month > first.slice(0, 7), on = month < latest;
  return (
    <>
      <nav className="month-nav" aria-label="Month">
        {back ? <Link className="arrow" href={at(stepMonth(month, -1))} aria-label={monthText(stepMonth(month, -1))}>‹</Link> : <span className="arrow" aria-hidden="true">‹</span>}
        <h2>{monthText(month)}</h2>
        {on ? <Link className="arrow" href={at(stepMonth(month, 1))} aria-label={monthText(stepMonth(month, 1))}>›</Link> : <span className="arrow" aria-hidden="true">›</span>}
        {month < now && <Link className="button quiet small" href={at(now)}>This month</Link>}
      </nav>
      <div className="diary-page">
      <div className="calendar">
        {WEEK.map((d) => <span key={d} className="weekday" aria-hidden="true">{d.slice(0, 3)}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={i} />)}
        {all.map((day, i) => {
          const here = days.get(day);
          if (!here) return <span key={day} className="square" aria-hidden="true">{i + 1}</span>;
          const top = here.find((r) => r.poster) ?? here[0];
          return (
            <a key={day} href={`#d${i + 1}`} className="square">
              <Poster path={top.poster} name="" size={342} />
              <span className="date">{i + 1}</span><span className="sr">{monthText(month).split(" ")[0]}: {here.length === 1 ? top.name : `${here.length} things`}</span>
              {here.length > 1 && <span className="more-badge" aria-hidden="true">+{here.length - 1}</span>}
            </a>
          );
        })}
      </div>
      <div className="diary">
        {rows.length === 0 && <p>{first ? "Nothing this month." : "Mark something as seen and it lands here, on the day you watched it."}</p>}
        {!first && <p><Link className="button" href="/browse">Find something you&apos;ve watched</Link></p>}
        {[...days].map(([day, list]) => (
          <section key={day} id={`d${Number(day.slice(8))}`}>
            <h3>{weekdayText(day)}</h3>
            <ul className="with-posters">{list.slice(0, MOST).map((r) => <Entry key={`${r.type}${r.id}-${r.season}-${r.again}`} row={r} />)}</ul>
            {list.length > MOST && <p className="hint">And {list.length - MOST} more.</p>}
          </section>
        ))}
      {undated > 0 && <p className="hint">{undated === 1 ? "One thing you've seen has" : `${undated.toLocaleString("en")} things you've seen have`} no date, so {undated === 1 ? "it isn't" : "they aren't"} in here.</p>}
      <p className="hint">To change a day, or add another time you watched something, open the film or season. Only you can see your diary.</p>
      </div>
      </div>
    </>
  );
}
