import { io } from "next/cache";
import Link from "next/link";
import { CountryPicker } from "@/components/country-picker";
import { BigOne } from "@/components/featured";
import { BecauseYouLiked } from "@/components/for-you";
import { FollowingShelf } from "@/components/feed";
import { Icon } from "@/components/icon";
import { Grid } from "@/components/grid";
import { RoomShelf } from "@/components/room-cards";
import { UpNextShelf } from "@/components/up-next";
import { TmdbProblem } from "@/components/tmdb-problem";
import { myCountry } from "@/lib/country";
import { browseOnly } from "@/lib/env";
import { parseFilters } from "@/lib/filters";
import { seenAmong } from "@/lib/seen";
import { justStarting } from "@/lib/suggestions";
import { browse, filterOptions, TmdbError, trending } from "@/lib/tmdb";

async function load() {
  await io();
  const country = await myCountry();
  try {
    const [films, shows, cinemas, options] = await Promise.all([
      trending("movie", "week"), trending("tv", "week"), browse(parseFilters({ region: country })), filterOptions(),
    ]);
    const [big, starting, rooms, next, liked, following] = await Promise.all([BigOne({ hottest: films[0] }), browseOnly() ? false : justStarting(), browseOnly() ? null : RoomShelf(), browseOnly() ? null : UpNextShelf(), browseOnly() ? null : BecauseYouLiked(), browseOnly() ? null : FollowingShelf()]);
    return { country, films, shows, cinemas: cinemas.cards, options, big, starting, rooms, next, liked, following };
  } catch (error) {
    if (!(error instanceof TmdbError)) throw error;
    return { error };
  }
}

export default async function Home() {
  const data = await load();
  if ("error" in data) return <div className="wrap"><h1>What did you just watch?</h1><TmdbProblem error={data.error} /></div>;
  const { country, films, shows, cinemas, options } = data;
  const seen = await seenAmong([...films, ...shows, ...cinemas]);
  const place = options.countries.find((c) => c.value === country)?.label ?? country;
  return (
    <>
      {data.big}
      <div className="wrap stack">
        {data.starting && <Link href="/welcome" className="tonight-link"><Icon name="heart" size={26} /><span><b>Tell us a few films you love</b><span>Pick up to 6, or bring in your history, and get suggestions straight away.</span></span><Icon name="right" /></Link>}
        <Link href="/tonight" className="tonight-link"><Icon name="moon" size={26} /><span><b>What should I watch tonight?</b><span>Say how you feel and how long you have, and get a few picks.</span></span><Icon name="right" /></Link>
        {data.next}
        {data.rooms}
        {data.following}
        {data.liked}
        <section>
          <div className="head">
            <h2>In cinemas in {place}</h2>
            <span className="row"><CountryPicker value={country} options={options.countries} /><Link className="button quiet small" href={`/browse?region=${country}`}>See all</Link></span>
          </div>
          {cinemas.length ? <Grid cards={cinemas} seen={seen} shelf /> : <p>No recent cinema releases are listed there.</p>}
        </section>
        <section>
          <div className="head"><h2>Hot films this week</h2><Link className="button quiet small" href="/browse">See all</Link></div>
          <Grid cards={films} seen={seen} shelf />
        </section>
        <section>
          <div className="head"><h2>Hot shows this week</h2><Link className="button quiet small" href="/browse?type=tv">See all</Link></div>
          <Grid cards={shows} seen={seen} shelf />
        </section>
      </div>
    </>
  );
}
