import { Posters } from "@/components/loading";

export default function Loading() {
  return (
    <div role="status" className="waiting">
      <span className="sr">Loading</span>
      <div className="hero tall" aria-hidden="true"><p className="lead">What did you just watch?</p></div>
      <div className="wrap"><Posters /></div>
    </div>
  );
}
