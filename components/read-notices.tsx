"use client";
import { useEffect } from "react";
import { readNotices } from "@/app/people-actions";
import { bellChanged } from "./bell";

/** Clears the number next to your name once you've opened the page. */
export function ReadNotices() {
  useEffect(() => { void readNotices().then(bellChanged).catch(() => {}); }, []);
  return null;
}
