"use client";
import { useEffect } from "react";
import { readNotices } from "@/app/people-actions";

/** Clears the number next to your name once you've opened the page. */
export function ReadNotices() {
  useEffect(() => { void readNotices().catch(() => {}); }, []);
  return null;
}
