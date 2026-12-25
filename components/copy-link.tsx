"use client";
import { useState } from "react";

export function CopyLink({ path }: { path: string }) {
  const [shown, setShown] = useState("");
  return (
    <>
      <button type="button" className="button quiet" onClick={async () => {
        const link = location.origin + path;
        // Copying only works on secure pages. Over plain Wi-Fi, show the link instead.
        try { await navigator.clipboard.writeText(link); setShown("Copied"); } catch { setShown(link); }
      }}>Copy link</button>
      {shown && <span role="status" className="link-text">{shown}</span>}
    </>
  );
}
