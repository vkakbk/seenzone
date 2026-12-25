import Image from "next/image";
import type { ReactNode } from "react";

/** A wide picture behind the top of a page. */
export function Hero({ backdrop, tall, children }: { backdrop: string | null; tall?: boolean; children: ReactNode }) {
  return (
    <section className={tall ? "hero tall" : "hero"}>
      {backdrop && (
        <picture>
          {/* Phones get a smaller copy: less than half the size, and it's the first thing the page waits for. */}
          <source media="(max-width: 780px)" srcSet={`https://image.tmdb.org/t/p/w780${backdrop}`} />
          <Image className="backdrop" src={`https://image.tmdb.org/t/p/w1280${backdrop}`} alt="" width={1280} height={720} unoptimized loading="eager" fetchPriority="high" />
        </picture>
      )}
      {children}
    </section>
  );
}
