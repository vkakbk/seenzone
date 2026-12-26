"use client";
import { useEffect } from "react";
import { reportBrowserProblem } from "./problem-actions";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  // One with a digest happened on the server, which has noted it already.
  useEffect(() => { if (!error.digest) reportBrowserProblem(location.pathname, `${error.name}: ${error.message}`).catch(() => {}); }, [error]);
  return (
    <div className="wrap status">
      <h1>This page didn&apos;t load</h1>
      <p>Something failed on our side. Your list is safe.</p>
      <button className="button" onClick={retry}>Try again</button>
    </div>
  );
}
