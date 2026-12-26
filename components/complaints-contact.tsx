import { complaintsName, contactEmail } from "@/lib/contact";

/** The person who answers complaints. The gap is easy to see until it's filled in. */
export function ComplaintsContact() {
  const name = complaintsName(), address = contactEmail();
  if (!name) return <p className="notice">The person who answers complaints hasn&apos;t been named yet. Their name will be here before Seenzone opens to everyone.</p>;
  return <p><b>{name}</b> answers complaints{address && <>. You can also write to <a href={`mailto:${address}`}>{address}</a></>}.</p>;
}
