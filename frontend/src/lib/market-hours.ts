// Market-hours helpers — computes "seconds until market close" for the
// user's chosen region, or the closest upcoming window if we're outside
// market hours / on a weekend.
//
// Times below are treated as the user's LOCAL clock (not the exchange's
// TZ). That's intentional — a NY trader tapping "Lock until close" at
// 3:00 pm ET wants a 1-hour lock, not "convert to your device's TZ then
// figure it out". Users trading a market outside their timezone can pick
// the "Custom" preset in a future iteration.

import AsyncStorage from "@react-native-async-storage/async-storage";

export type MarketRegion = "us" | "india" | "uk" | "eu";

export interface RegionInfo {
  id: MarketRegion;
  label: string;
  flag: string;
  openHour: number;     // 24h, local time
  openMinute: number;
  closeHour: number;
  closeMinute: number;
  // Weekdays are 1-5 (Mon–Fri). Weekends 0/6 are always closed.
}

export const REGIONS: Record<MarketRegion, RegionInfo> = {
  us: {
    id: "us",
    label: "US Markets · NYSE/NASDAQ",
    flag: "🇺🇸",
    openHour: 9, openMinute: 30,
    closeHour: 16, closeMinute: 0,
  },
  india: {
    id: "india",
    label: "India Markets · NSE/BSE",
    flag: "🇮🇳",
    openHour: 9, openMinute: 15,
    closeHour: 15, closeMinute: 30,
  },
  uk: {
    id: "uk",
    label: "UK Markets · LSE",
    flag: "🇬🇧",
    openHour: 8, openMinute: 0,
    closeHour: 16, closeMinute: 30,
  },
  eu: {
    id: "eu",
    label: "EU Markets · Euronext",
    flag: "🇪🇺",
    openHour: 9, openMinute: 0,
    closeHour: 17, closeMinute: 30,
  },
};

// Auto-detect from the device's TZ. Falls back to US.
export function detectRegion(): MarketRegion {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (/^Asia\/(Kolkata|Calcutta|Delhi|Mumbai)/i.test(tz)) return "india";
    if (/^Europe\/(London|Belfast|Dublin)/i.test(tz)) return "uk";
    if (/^Europe\//.test(tz)) return "eu";
  } catch { /* noop */ }
  return "us";
}

const REGION_KEY = "ironlock.market_region.v1";
export async function loadRegion(): Promise<MarketRegion> {
  try {
    const raw = await AsyncStorage.getItem(REGION_KEY);
    if (raw && (raw in REGIONS)) return raw as MarketRegion;
  } catch { /* noop */ }
  return detectRegion();
}
export async function saveRegion(r: MarketRegion): Promise<void> {
  try { await AsyncStorage.setItem(REGION_KEY, r); } catch { /* noop */ }
}

// ---------------------------------------------------------------------------
// Core scheduler — given "now", return the current market state + the
// number of seconds we should lock for (until close).
// ---------------------------------------------------------------------------
export type MarketStatus = "open" | "pre_open" | "post_close" | "weekend";

export interface MarketWindow {
  status: MarketStatus;
  now: Date;
  todayOpen: Date;
  todayClose: Date;
  nextOpen: Date;        // The next open (today if pre_open, else tomorrow/Monday)
  nextClose: Date;       // The next close (today if open, else corresponds to nextOpen)
  secondsUntilNextOpen: number;
  secondsUntilNextClose: number;
  // "Recommended lock duration" — used by the Vault CTA:
  //   - If OPEN now → seconds from now → today's close
  //   - Else       → seconds from now → next open + full-day window
  recommendedLockSeconds: number;
}

function _atTime(base: Date, h: number, m: number): Date {
  const d = new Date(base);
  d.setHours(h, m, 0, 0);
  return d;
}

function _isWeekend(d: Date): boolean {
  const w = d.getDay();
  return w === 0 || w === 6;
}

function _nextWeekday(from: Date): Date {
  const d = new Date(from);
  do {
    d.setDate(d.getDate() + 1);
    d.setHours(0, 0, 0, 0);
  } while (_isWeekend(d));
  return d;
}

export function computeMarketWindow(region: MarketRegion, now: Date = new Date()): MarketWindow {
  const info = REGIONS[region];
  const todayOpen = _atTime(now, info.openHour, info.openMinute);
  const todayClose = _atTime(now, info.closeHour, info.closeMinute);
  const weekend = _isWeekend(now);

  let status: MarketStatus;
  let nextOpen: Date;
  let nextClose: Date;

  if (weekend) {
    status = "weekend";
    const monday = _nextWeekday(now);
    nextOpen = _atTime(monday, info.openHour, info.openMinute);
    nextClose = _atTime(monday, info.closeHour, info.closeMinute);
  } else if (now < todayOpen) {
    status = "pre_open";
    nextOpen = todayOpen;
    nextClose = todayClose;
  } else if (now >= todayOpen && now < todayClose) {
    status = "open";
    nextOpen = todayOpen;
    nextClose = todayClose;
  } else {
    status = "post_close";
    const nd = _nextWeekday(now);
    nextOpen = _atTime(nd, info.openHour, info.openMinute);
    nextClose = _atTime(nd, info.closeHour, info.closeMinute);
  }

  const secondsUntilNextOpen = Math.max(0, Math.floor((nextOpen.getTime() - now.getTime()) / 1000));
  const secondsUntilNextClose = Math.max(0, Math.floor((nextClose.getTime() - now.getTime()) / 1000));

  // Recommended lock:
  //   OPEN now       → until today's close.
  //   Else           → until nextClose (covers the pre-open buffer + full session).
  const recommendedLockSeconds = status === "open"
    ? secondsUntilNextClose
    : secondsUntilNextClose;

  return {
    status,
    now,
    todayOpen,
    todayClose,
    nextOpen,
    nextClose,
    secondsUntilNextOpen,
    secondsUntilNextClose,
    recommendedLockSeconds,
  };
}

// Convenience: nicely format "3 h 24 m" (drops zero units)
export function formatHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (h === 0 && m < 10) parts.push(`${sec}s`);
  return parts.join(" ") || "0s";
}

export function humanTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function humanDay(d: Date, ref: Date = new Date()): string {
  const dayMs = 24 * 60 * 60 * 1000;
  const dRef = new Date(ref); dRef.setHours(0, 0, 0, 0);
  const dD = new Date(d); dD.setHours(0, 0, 0, 0);
  const diff = Math.round((dD.getTime() - dRef.getTime()) / dayMs);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long" });
}
