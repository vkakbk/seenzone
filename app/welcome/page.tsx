import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Grid } from "@/components/grid";
import { Icon } from "@/components/icon";
import { TmdbProblem } from "@/components/tmdb-problem";
import { WelcomePicker } from "@/components/welcome-picker";
import { myCountry } from "@/lib/country";
import { browseOnly } from "@/lib/env";
import { forYou } from "@/lib/suggestions";
import { getViewer } from "@/lib/supabase";
import { wellKnown } from "@/lib/tmdb";

export const metadata: Metadata = { title: "Welcome" };

export default async function Welcome({ searchParams }: PageProps<"/welcome">) {
  if (browseOnly()) redirect("/");
  const [viewer, { done }] = await Promise.all([getViewer(), searchParams]);
  if (!viewer) redirect("/signin?next=/welcome");
  let data;
  try {
    data = done ? { cards: await forYou(12) } : { films: await wellKnown(await myCountry()) };
  } catch (error) {
    data = { error };
  }
  if ("error" in data) return <div className="wrap"><h1>Welcome, {viewer.username}</h1><TmdbProblem error={data.error} /><p><Link className="button" href="/">Go to the home page</Link></p></div>;

  if (data.cards) return (
    <div className="wrap">
      <h1>{data.cards.length ? "You might like these" : "You're all set"}</h1>
      <p>{data.cards.length ? "Press the bookmark to put one on your want list, or the cross if it isn't for you. There's more in My list, under For you." : "Your favourites are on your profile. Suggestions come as you add more."}</p>
      {data.cards.length > 0 && <Grid cards={data.cards} seen={new Map()} skippable />}
      <section className="part">
        <h2>What next?</h2>
        <p className="actions">
          <Link className="button" href="/">Look around</Link>
          <Link className="button quiet" href="/import"><Icon name="list" />Bring in your history</Link>
          <Link className="button quiet" href="/tonight"><Icon name="moon" />Find something for tonight</Link>
        </p>
      </section>
    </div>
  );
  return (
    <div className="wrap">
      <h1>Welcome, {viewer.username}</h1>
      <p className="lead">Pick up to 6 films you love, and we&apos;ll suggest what to watch next.</p>
      <p>They&apos;ll be marked as seen and become your favourites, which anyone can see on your profile. You can change them later. If you keep track on Letterboxd or IMDb already, bring that in instead.</p>
      <p className="actions"><Link className="button quiet" href="/import"><Icon name="list" />Bring in your history</Link><Link className="button quiet" href="/">Skip for now</Link></p>
      <WelcomePicker films={data.films!.map(({ id, name, poster, year }) => ({ id, name, poster, year }))} />
    </div>
  );
}
