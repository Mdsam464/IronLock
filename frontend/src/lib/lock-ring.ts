/** Geometry is in the cropped timer artwork's 852×1675 coordinate space. */
export const LOCK_RING = { cx: 429, cy: 377, radius: 248, clipRadius: 310, x: 139, y: 87, size: 580 };

export function remainingRingRatio(remaining: number, duration: number): number {
  if (!Number.isFinite(remaining) || !Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(1, Math.max(0, remaining / duration));
}

/** Elapsed dark arc grows clockwise from 12; cyan is everything still ahead. */
export function remainingRingGeometry(ratio: number) {
  const remaining = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const angle = (1 - remaining) * Math.PI * 2;
  const { cx, cy, radius, clipRadius: outer } = LOCK_RING;
  const x = cx + outer * Math.sin(angle);
  const y = cy - outer * Math.cos(angle);
  const sector = remaining > 0 && remaining < 1
    ? `M ${cx} ${cy} L ${x} ${y} A ${outer} ${outer} 0 ${remaining > 0.5 ? 1 : 0} 1 ${cx} ${cy - outer} Z`
    : "";
  return { remaining, sector, headX: cx + radius * Math.sin(angle), headY: cy - radius * Math.cos(angle) };
}