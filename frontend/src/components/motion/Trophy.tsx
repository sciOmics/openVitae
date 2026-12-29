import { IconTrophyFilled } from "@tabler/icons-react";

const ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

/** A new best: the cup drops in and confetti bursts around it, once. */
export function Trophy({ size = 32 }: { size?: number }) {
  return (
    <span className="ov-trophy" style={{ width: size, height: size }} aria-hidden>
      <IconTrophyFilled size={size} />
      {ANGLES.map((angle) => (
        <i key={angle} style={{ "--a": `${angle}deg` } as React.CSSProperties} />
      ))}
    </span>
  );
}
