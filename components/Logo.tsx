// Endstep mark: a turned card with a stepped corner. Flat colour only, no gradients.
export const MARK_PATH =
  "M11 2H29a3 3 0 0 1 3 3V24H26V31H20V38H11a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z";

export function Mark({ size = 40, color = "var(--red)" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <path transform="rotate(12 20 20)" d={MARK_PATH} fill={color} />
    </svg>
  );
}

export default function Logo({ size = 40, wordColor = "var(--white)" }: { size?: number; wordColor?: string }) {
  return (
    <span className="logo" style={{ color: wordColor }}>
      <Mark size={size} />
      <span className="logo-word" style={{ fontSize: size * 0.8 }}>Endstep</span>
    </span>
  );
}
