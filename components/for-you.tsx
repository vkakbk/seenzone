import Link from "next/link";
import { becauseYouLiked, forYou } from "@/lib/suggestions";
import { Grid } from "./grid";

/** One favourite a day, for the home page. */
export async function BecauseYouLiked() {
  const pick = await becauseYouLiked();
  if (!pick) return null;
  return (
    <section>
      <div className="head"><h2>Because you liked {pick.name}</h2><Link className="button quiet small" href="/seen?show=for-you">More for you</Link></div>
      <Grid cards={pick.cards} seen={new Map()} shelf skippable />
    </section>
  );
}

export async function ForYouPage() {
  const cards = await forYou(48);
  return cards.length ? (
    <>
      <p>Picked from your favourites and everything you rated 8 or more. Press the cross on anything that isn&apos;t for you.</p>
      <Grid cards={cards} seen={new Map()} skippable />
    </>
  ) : <><p>No suggestions right now. They come from your favourites and everything you rate 8 or more, so add a few more.</p><p><Link className="button" href="/seen">See your list</Link></p></>;
}
