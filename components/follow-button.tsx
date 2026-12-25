"use client";
import { useOptimistic, useState, useTransition } from "react";
import { followStar, setFollow } from "@/app/follow-actions";
import { Icon } from "./icon";

export function FollowButton({ name, on, star }: { name: string; on: boolean; /** TMDB's number, for an actor or director */ star?: number }) {
  const [shown, show] = useOptimistic(on);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  return (
    <>
      <button type="button" className={shown ? "button quiet" : "button"} disabled={busy} onClick={() => start(async () => {
        show(!shown);
        setError((await (star ? followStar(star, !shown) : setFollow(name, !shown)).catch(() => ({ error: "That didn't save. Check your connection." }))).error ?? "");
      })}>{shown && <Icon name="check" />}{shown ? "Following" : "Follow"}<span className="sr"> {name}</span></button>
      <span role="alert" className="error">{error}</span>
    </>
  );
}
