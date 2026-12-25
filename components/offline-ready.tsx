"use client";
import { useEffect } from "react";

/** Sets up the "You're not connected" page. */
export function OfflineReady() {
  useEffect(() => { if (process.env.NODE_ENV === "production") navigator.serviceWorker?.register("/sw.js").catch(() => {}); }, []);
  return null;
}
