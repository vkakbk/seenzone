import { TmdbError } from "@/lib/tmdb";

/** Explains a catalogue failure. Anything else is a real bug, so it is rethrown. */
export function TmdbProblem({ error }: { error: unknown }) {
  if (!(error instanceof TmdbError)) throw error;
  if (error.kind === "no-key" || error.kind === "bad-key") {
    return (
      <div className="notice" role="alert">
        <h2>{error.kind === "no-key" ? "Add your TMDB token" : "TMDB rejected the token"}</h2>
        <p>
          The catalogue needs a TMDB API read access token. Copy it from your TMDB account settings, paste it after
          <code> TMDB_ACCESS_TOKEN=</code> in <code>.env.local</code>, then restart the site.
        </p>
      </div>
    );
  }
  return (
    <div className="notice" role="alert">
      <h2>The film database isn&apos;t answering</h2>
      <p>Refresh the page in a minute.</p>
    </div>
  );
}
