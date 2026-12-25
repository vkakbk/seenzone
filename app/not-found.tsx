import Link from "next/link";

export default function NotFound() {
  return (
    <div className="wrap status">
      <h1>We can&apos;t find that one</h1>
      <p>The link may be wrong, or the title was removed.</p>
      <p className="actions"><Link className="button" href="/search">Search the catalogue</Link><Link className="button quiet" href="/">Home</Link></p>
    </div>
  );
}
