/** A round tick: an open ring, or filled with the mark drawn once done. It's a picture; the
 * button around it says what it does. */
export function Tick({ done, size = 44 }: { done: boolean; size?: number }) {
  return (
    <svg className="ov-tick" data-done={done || undefined} width={size} height={size} viewBox="0 0 44 44" aria-hidden>
      <circle className="ring" cx="22" cy="22" r="20" />
      <circle className="fill" cx="22" cy="22" r="21" />
      <path className="mark" d="M13 22.5l6 6 12-13" />
    </svg>
  );
}
