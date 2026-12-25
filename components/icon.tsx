const SHAPES = {
  search: <><circle cx="11" cy="11" r="7" /><path d="M16.5 16.5L21 21" /></>,
  home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />,
  chat: <path d="M4 5h16v11H10l-5 4v-4H4z" />,
  list: <path d="M6 4h12v17l-6-4-6 4z" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15z" /><path d="M10 21h4" /></>,
  flag: <path d="M6 21V4h11l-2.500 4L17 12H6" />,
  rows: <path d="M4 6h16M4 12h10M4 18h10M18 12v7M14.500 15.500h7" />,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500c1-4 4-6 7.500-6s6.500 2 7.500 6" /></>,
  cross: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.500 4.500L19 7.500" />,
  filter: <path d="M4 7h16M7 12h10M10 17h4" />,
  play: <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />,
  calendar: <path d="M4 6h16v14H4zM4 10.500h16M8 3v4M16 3v4" />,
  poll: <path d="M5 20V11M12 20V4M19 20v-6" />,
  moon: <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z" />,
  again: <path d="M20 5v5h-5M19.500 10A8 8 0 1 0 20 14" />,
  hide: <path d="M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6zM5 20L19 4" />,
  heart: <path d="M12 20s-7.500-4.600-7.500-10A4.200 4.200 0 0 1 12 7.300 4.200 4.200 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z" />,
  star: <path d="M12 3l2.700 5.800 6.300.700-4.700 4.300 1.300 6.200L12 16.900 6.400 20l1.300-6.200L3 9.500l6.300-.700z" fill="currentColor" stroke="none" />,
};

export function Icon({ name, size = 20 }: { name: keyof typeof SHAPES; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SHAPES[name]}
    </svg>
  );
}

export function Score({ value, by }: { value: number | null; by?: string }) {
  if (!value) return null;
  return <span className="rating"><Icon name="star" size={15} /><span><span className="sr">Rated </span>{value.toFixed(1)}{by ? ` ${by}` : <span className="sr"> out of 10</span>}</span></span>;
}
