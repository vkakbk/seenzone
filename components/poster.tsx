import Image from "next/image";

export function Poster({ path, name, size, eager }: { path: string | null; name: string; size: 342 | 500; eager?: boolean }) {
  if (!path) return <div className="poster blank" aria-hidden="true">{name}</div>;
  // TMDB already serves resized images, so skip ours.
  return (
    <Image className="poster" src={`https://image.tmdb.org/t/p/w${size}${path}`} alt="" width={size} height={size * 1.5}
      unoptimized loading={eager ? "eager" : "lazy"} />
  );
}
