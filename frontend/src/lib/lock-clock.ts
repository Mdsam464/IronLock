/** Only a server snapshot starts/re-anchors the display. Never use device wall time. */
export type CountdownAnchor = { remainingSeconds: number; monotonicMs: number };
export type ClockSample = { monotonicMs: number; wallMs: number };
export const monotonicNow = () => globalThis.performance?.now?.() ?? 0;

export function remainingAt(anchor: CountdownAnchor, monotonicMs: number): number {
  const elapsed = Math.max(0, monotonicMs - anchor.monotonicMs) / 1000;
  return Math.max(0, Math.ceil(anchor.remainingSeconds - elapsed));
}
export function clockChanged(previous: ClockSample, current: ClockSample): boolean {
  return Math.abs((current.wallMs - previous.wallMs) - (current.monotonicMs - previous.monotonicMs)) > 10000;
}
export function lockProgress(remaining: number, duration: number): number {
  return duration > 0 ? Math.min(100, Math.max(0, (1 - remaining / duration) * 100)) : 0;
}
export function activeTimerLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map(n => String(n).padStart(2, "0")).join(":");
}