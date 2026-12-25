import type { Metadata } from "next";

export const metadata: Metadata = { title: "About and credits" };

export default function About() {
  return (
    <div className="wrap prose">
      <h1>About Seenzone</h1>
      <p>Find any film or show, and keep track of what you&apos;ve seen. Shows are tracked by episode, and descriptions of episodes you haven&apos;t seen stay blurred until you tap them.</p>
      <h2 className="small">Put it on your phone</h2>
      <p>Seenzone can sit on your home screen and open like an app. On an iPhone or iPad, open it in Safari, press Share, then Add to Home Screen. On Android, open it in Chrome, press the three dots, then Add to home screen.</p>
      <h2 className="small">Credits</h2>
      <p>Titles, descriptions, ratings and images come from <a href="https://www.themoviedb.org">The Movie Database (TMDB)</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      <p>Where-to-watch listings come from <a href="https://www.justwatch.com">JustWatch</a>, through TMDB. Seenzone earns nothing from those links.</p>
      <p>Trailers play in YouTube&apos;s own player. Nothing loads from YouTube until you press play, and then <a href="https://www.youtube.com/t/terms">YouTube&apos;s terms</a> and <a href="https://policies.google.com/privacy">Google&apos;s privacy policy</a> apply.</p>
    </div>
  );
}
