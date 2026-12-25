"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="wrap status">
      <h1>This page didn&apos;t load</h1>
      <p>Something failed on our side. Your list is safe.</p>
      <button className="button" onClick={reset}>Try again</button>
    </div>
  );
}
