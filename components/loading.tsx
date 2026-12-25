function Bar({ w, h = 18 }: { w: string; h?: number }) {
  return <span className="bone" style={{ width: w, height: h }} />;
}

export function Posters() {
  return (
    <div className="grid" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => <div key={i}><span className="bone poster" /><Bar w="80%" /><Bar w="45%" h={14} /></div>)}
    </div>
  );
}

export function ListLoading() {
  return <div className="wrap waiting" role="status"><span className="sr">Loading</span><Bar w="min(320px, 70%)" h={40} /><Posters /></div>;
}

export function TitleLoading() {
  return (
    <div className="hero waiting" role="status">
      <span className="sr">Loading</span>
      <div className="title" aria-hidden="true">
        <div className="frame"><span className="bone poster" /></div>
        <div><Bar w="75%" h={52} /><Bar w="40%" /><Bar w="190px" h={52} /><Bar w="95%" /><Bar w="90%" /><Bar w="60%" /></div>
      </div>
    </div>
  );
}

/** A film reel, turning. */
export function Reel() {
  return (
    <div className="wrap waiting reel" role="status">
      <svg viewBox="0 0 100 100" width="76" height="76" aria-hidden="true">
        <path fillRule="evenodd" d="M50 2a48 48 0 1 0 0 96a48 48 0 1 0 0-96Z
          M50 11a12 12 0 1 1 0 24a12 12 0 1 1 0-24Z M75.7 29.7a12 12 0 1 1 0 24a12 12 0 1 1 0-24Z M65.9 59.8a12 12 0 1 1 0 24a12 12 0 1 1 0-24Z
          M34.1 59.8a12 12 0 1 1 0 24a12 12 0 1 1 0-24Z M24.3 29.7a12 12 0 1 1 0 24a12 12 0 1 1 0-24Z M50 45a5 5 0 1 1 0 10a5 5 0 1 1 0-10Z" />
      </svg>
      <span>Loading</span>
    </div>
  );
}
