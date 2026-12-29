import { IconTrash } from "@tabler/icons-react";
import { useRef, useState, type ReactNode } from "react";

// How far a row slides open to show Delete.
const REVEAL = 88;

/**
 * A row that slides left to show a Delete button behind it; sliding it most of the way across
 * deletes it at once. Up-and-down movement is left to the page, so it still scrolls. The button
 * can also be reached with Tab, which opens the row.
 */
export function SwipeToDelete({
  label,
  onDelete,
  children,
}: {
  /** The Delete button's name, e.g. "Delete set 2 of Bench press". */
  label: string;
  onDelete: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const front = useRef<HTMLDivElement>(null);
  const latest = useRef(0); // the offset during a drag, before React has rendered it
  const drag = useRef<{ x: number; y: number; base: number; id: number; on: boolean } | null>(null);
  const justDragged = useRef(false);

  function slide(to: number) {
    latest.current = to;
    setOffset(to);
  }

  return (
    <div className="ov-swipe">
      <button
        type="button"
        className="ov-swipe-delete"
        aria-label={label}
        onClick={onDelete}
        onFocus={() => slide(-REVEAL)}
        onBlur={() => slide(0)}
      >
        <IconTrash size={18} aria-hidden />
        <span aria-hidden>Delete</span>
      </button>
      <div
        ref={front}
        className="ov-swipe-front"
        data-dragging={dragging || undefined}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          drag.current = { x: event.clientX, y: event.clientY, base: offset, id: event.pointerId, on: false };
        }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!d || d.id !== event.pointerId) return;
          const dx = event.clientX - d.x;
          const dy = event.clientY - d.y;
          if (!d.on) {
            // A scroll, not a swipe: let it be.
            if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
              drag.current = null;
              return;
            }
            if (Math.abs(dx) < 10) return;
            d.on = true;
            setDragging(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          slide(Math.min(0, d.base + dx));
        }}
        onPointerUp={(event) => {
          const d = drag.current;
          drag.current = null;
          if (!d || d.id !== event.pointerId) return;
          if (!d.on) {
            if (d.base !== 0) slide(0); // a tap on an open row closes it
            return;
          }
          setDragging(false);
          // The click that follows, if any, comes before the next task.
          justDragged.current = true;
          setTimeout(() => (justDragged.current = false), 0);
          const width = front.current?.offsetWidth ?? 320;
          if (latest.current < -width / 2) {
            slide(0);
            onDelete();
          } else {
            slide(latest.current < -REVEAL / 2 ? -REVEAL : 0);
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
          slide(0);
        }}
        // A drag that ends over a button isn't a tap on it.
        onClickCapture={(event) => {
          if (!justDragged.current) return;
          event.stopPropagation();
          event.preventDefault();
        }}
      >
        {children}
      </div>
    </div>
  );
}
