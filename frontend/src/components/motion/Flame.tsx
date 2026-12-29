/** A streak's flame: amber, then orange from a week, then red from a month. */
export function Flame({ days, size = 16 }: { days: number; size?: number }) {
  const tier = days >= 30 ? 3 : days >= 7 ? 2 : 1;
  return (
    <svg className="ov-flame" data-tier={tier} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path
        className="outer"
        d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1.2-3.8 2.5-5 .3 1.6 1 2.6 2 3C11 8.5 11.3 5.8 12 3z"
      />
      <path className="inner" d="M12 12.5c.8 1.2 2 2 2 3.6a2 2 0 0 1-4 0c0-1.2.9-2 2-3.6z" />
    </svg>
  );
}
