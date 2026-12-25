import { Posters } from "@/components/loading";

export default function Loading() {
  return (
    <div role="status" className="waiting">
      <span className="sr">Loading</span>
      <div className="hero" aria-hidden="true"><p className="hero-line">What did you just watch?</p><span className="hero-box" /></div>
      <div className="wrap"><Posters /></div>
    </div>
  );
}
