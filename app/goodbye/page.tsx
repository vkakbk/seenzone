import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Account deleted" };

export default function Goodbye() {
  return (
    <div className="wrap status">
      <h1>Your account is deleted</h1>
      <p>Your list, ratings, reviews and messages are gone, and your email address has been removed. You can still look around.</p>
      <p><Link className="button" href="/">Go to the home page</Link></p>
    </div>
  );
}
