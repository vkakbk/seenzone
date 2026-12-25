import Image from "next/image";

export function Poster({ path, name, size, eager }: { path: string | null; name: string; size: 342 | 500; eager?: boolean }) {
  if (!path) return <div className="poster blank" aria-hidden="true">{name}</div>;
  const address = (width: number) => `https://image.tmdb.org/t/p/w${width}${path}`;
  // TMDB already serves resized images, so skip ours.
  const picture = <Image className="poster" src={address(size)} alt="" width={size} height={size * 1.5} unoptimized loading={eager ? "eager" : "lazy"} />;
  return size === 500 ? <picture><source media="(max-width: 780px)" srcSet={address(342)} />{picture}</picture> : picture;
}
