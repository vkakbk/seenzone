import { contactEmail } from "@/lib/contact";

export function EmailUs() {
  const address = contactEmail();
  if (!address) return <p className="notice">There&apos;s no public contact address yet. It will be here before Seenzone opens to everyone.</p>;
  return <p><a className="button" href={`mailto:${address}`}>{address}</a></p>;
}
