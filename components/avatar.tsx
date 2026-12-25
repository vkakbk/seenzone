import Image from "next/image";

export const COLOURS = [["#3b56e0", "Blue"], ["#b3261e", "Red"], ["#0f7a53", "Green"], ["#8e3bd0", "Purple"], ["#a34a00", "Orange"], ["#0b7285", "Teal"], ["#b0256f", "Pink"], ["#4a5580", "Grey"]] as const;
export type Look = { name: string; colour: number; picture: string | null };

/** A favourite's poster, or the first letter on the person's colour. */
export function Avatar({ name, colour, picture, size = 34 }: Look & { size?: number }) {
  if (picture) return <Image className="avatar" src={`https://image.tmdb.org/t/p/${size > 60 ? "w342" : "w154"}${picture}`} alt="" width={size} height={size} unoptimized loading="lazy" />;
  return <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * .45, background: COLOURS[colour]?.[0] }}>{name[0].toUpperCase()}</span>;
}
