"use client";
import { useState } from "react";
import { splitSpoilers, withoutMarks } from "@/lib/spoilers";
import { Spoiler } from "./spoiler";

export function Hidden({ children }: { children: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <span className="hidden-bit" data-open="true">{children}</span>;
  return (
    <button type="button" className="hidden-bit" aria-label="Show spoiler" onClick={() => setOpen(true)}><span aria-hidden="true">{children}</span></button>
  );
}

export function ReviewText({ body, spoiler, by }: { body: string; spoiler: boolean; by: string }) {
  if (spoiler) return <Spoiler label={`review by ${by}`}>{withoutMarks(body)}</Spoiler>;
  return <p className="review-text">{splitSpoilers(body).map((p, i) => (p.spoiler ? <Hidden key={i}>{p.text}</Hidden> : p.text))}</p>;
}
