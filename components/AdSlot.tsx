// Reserved ad space. Renders nothing until NEXT_PUBLIC_ADS_ENABLED=1, so layout never jumps
// when ads switch on. Sizes are the standard units the ad networks fill.
// Rules: never inside standings tables, never above the event title, max 3 per page.
const SIZES = {
  leaderboard: { w: 728, h: 90 },
  rectangle: { w: 300, h: 250 },
  sidebar: { w: 300, h: 600 },
  mobile: { w: 320, h: 100 },
} as const;

export default function AdSlot({ id, size }: { id: string; size: keyof typeof SIZES }) {
  if (process.env.NEXT_PUBLIC_ADS_ENABLED !== "1") return null;
  const { w, h } = SIZES[size];
  return (
    <div
      id={`ad-${id}`}
      data-ad-slot={id}
      aria-label="Advertisement"
      style={{ width: "100%", maxWidth: w, minHeight: h, margin: "24px auto", background: "var(--stripe)" }}
    />
  );
}
