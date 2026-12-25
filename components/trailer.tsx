"use client";
import Image from "next/image";
import { useRef, useState } from "react";
import type { Trailer as Video } from "@/lib/watch";
import { Icon } from "./icon";

/** Plays on the page in YouTube's own player. Nothing loads from YouTube until it's pressed. */
export function Trailer({ video, title, picture }: { video: Video; title: string; picture?: string | null }) {
  const box = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  const open = () => { setPlaying(true); box.current?.showModal(); };
  return (
    <>
      {picture === undefined
        ? <button type="button" className="button quiet" onClick={open}><Icon name="play" />Trailer</button>
        : (
          <button type="button" className="trailer" onClick={open}>
            {picture && <Image src={`https://image.tmdb.org/t/p/w780${picture}`} alt="" width={780} height={439} unoptimized />}
            <span className="play"><Icon name="play" size={32} /></span>
            <span className="caption"><span className="sr">Play: </span>{video.name}</span>
          </button>
        )}
      <dialog ref={box} className="player" aria-label={`${title}: ${video.name}`} onClose={() => setPlaying(false)} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
        <div className="player-bar">
          <a className="button quiet small" href={`https://www.youtube.com/watch?v=${video.key}`} target="_blank" rel="noopener">Open on YouTube</a>
          <button type="button" className="button quiet small" onClick={() => box.current?.close()}>Close</button>
        </div>
        {playing && (
          <iframe src={`https://www.youtube-nocookie.com/embed/${video.key}?autoplay=1&rel=0&playsinline=1`} title={video.name}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        )}
      </dialog>
    </>
  );
}
