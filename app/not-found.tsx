import Link from "next/link";

export default function NotFound() {
  return (
    <div className="wrap status">
      <h1>We can&apos;t find that one</h1>
      <p>The link may be wrong, or the title was removed. <Link href="/">Search the catalogue</Link></p>
    </div>
  );
}
