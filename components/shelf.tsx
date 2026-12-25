"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icon";

/** A row that scrolls sideways, with a button on the tile at each edge while there's more that way. */
export function Shelf({ kind = "", label, children }: { kind?: string; label?: string; children: ReactNode }) {
  const row = useRef<HTMLUListElement>(null), left = useRef<HTMLButtonElement>(null), right = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = row.current!;
    const look = () => {
      const now = { left: el.scrollLeft > 8, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 8 };
      setMore((old) => (old.left === now.left && old.right === now.right ? old : now));
    };
    const watch = new ResizeObserver(look);
    watch.observe(el);
    el.addEventListener("scroll", look, { passive: true });
    return () => { watch.disconnect(); el.removeEventListener("scroll", look); };
  }, [children]);
  // At either end one button goes away. If the keyboard was on it, carry on from the other.
  useEffect(() => {
    if (document.activeElement !== document.body || !row.current?.dataset.pressed) return;
    if (!more.right) left.current?.focus({ preventScroll: true });
    else if (!more.left) right.current?.focus({ preventScroll: true });
  }, [more]);
  const go = (way: 1 | -1) => {
    const el = row.current!;
    el.dataset.pressed = "true";
    el.scrollBy({ left: way * Math.max(el.clientWidth * 0.75, 150), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <div className={`shelf-box ${kind}`} onBlur={(e) => { if (e.relatedTarget) delete row.current?.dataset.pressed; }}>
      {more.left && <button ref={left} type="button" className="slide" data-way="left" aria-label="Scroll back" title="Back" onClick={() => go(-1)}><Icon name="left" size={26} /></button>}
      <ul ref={row} className={`shelf ${kind}`} aria-label={label}>{children}</ul>
      {more.right && <button ref={right} type="button" className="slide" data-way="right" aria-label="Scroll to more" title="More" onClick={() => go(1)}><Icon name="right" size={26} /></button>}
    </div>
  );
}
