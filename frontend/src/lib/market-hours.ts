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

export type MarketRegion = "us" | "india" | "uk" | "eu" | "custom";

export interface RegionInfo {
  id: MarketRegion;
  label: string;
  flag: string;
  openHour: number;     // 24h, local time
  openMinute: number;
  closeHour: number;
  closeMinute: number;
  // Weekdays are 1-5 (Mon–Fri). Weekends 0/6 are always closed.
  // If `includeWeekends` is true (custom regions only), the schedule
  // runs 7-days-a-week — useful for crypto, forex or 24/7 desks.
  includeWeekends?: boolean;
}

// User-configurable hours for MarketRegion = "custom". Persisted to
// AsyncStorage so a trader who day-trades e.g. TSE 09:00–15:00 with
// weekend positions can save it once and one-tap seal thereafter.
export interface CustomHours {
  openHour: number;
  openMinute: number;
  closeHour: number;
  closeMinute: number;
  includeWeekends: boolean;
  label?: string;
}

export const DEFAULT_CUSTOM_HOURS: CustomHours = {
  openHour: 9,
  openMinute: 0,
  closeHour: 17,
  closeMinute: 0,
  includeWeekends: false,
  label: "Custom Hours",
};

// Static base regions. The "custom" entry is a placeholder — its
// hours get overlaid at runtime from `loadCustomHours()`.
export const BASE_REGIONS: Record<Exclude<MarketRegion, "custom">, RegionInfo> = {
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

// The full REGIONS map exposed to the UI — includes the dynamic
// "custom" entry with default hours (overridden by `loadCustomHours`).
export const REGIONS: Record<MarketRegion, RegionInfo> = {
  ...BASE_REGIONS,
  custom: {
    id: "custom",
    label: "Custom Market Hours",
    flag: "⚙️",
    openHour: DEFAULT_CUSTOM_HOURS.openHour,
    openMinute: DEFAULT_CUSTOM_HOURS.openMinute,
    closeHour: DEFAULT_CUSTOM_HOURS.closeHour,
    closeMinute: DEFAULT_CUSTOM_HOURS.closeMinute,
    includeWeekends: DEFAULT_CUSTOM_HOURS.includeWeekends,
  },
};

// Build a live RegionInfo for "custom" from stored hours. Callers
// that need timing-accurate math should call `getRegionInfo(region)`
// instead of reading REGIONS[region] directly.
export function makeCustomRegion(h: CustomHours): RegionInfo {
  return {
    id: "custom",
    label: h.label || "Custom Market Hours",
    flag: "⚙️",
    openHour: h.openHour,
    openMinute: h.openMinute,
    closeHour: h.closeHour,
    closeMinute: h.closeMinute,
    includeWeekends: !!h.includeWeekends,
  };
}

const CUSTOM_HOURS_KEY = "ironlock.market_custom_hours.v1";
export async function loadCustomHours(): Promise<CustomHours> {
  // Backwards-compat helper: returns the ACTIVE preset's hours (or the
  // v1 legacy single-slot doc if that's all we have). New code should
  // prefer `loadCustomPresets()` + `loadActiveCustomPresetId()`.
  try {
    const bundle = await loadCustomPresetsBundle();
    const active = bundle.presets.find((p) => p.id === bundle.activeId)
      || bundle.presets[0];
    if (active) {
      return {
        openHour: active.openHour,
        openMinute: active.openMinute,
        closeHour: active.closeHour,
        closeMinute: active.closeMinute,
        includeWeekends: active.includeWeekends,
        label: active.name,
      };
    }
    const raw = await AsyncStorage.getItem(CUSTOM_HOURS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        typeof parsed?.openHour === "number" &&
        typeof parsed?.closeHour === "number"
      ) {
        return {
          openHour: clampHour(parsed.openHour),
          openMinute: clampMinute(parsed.openMinute),
          closeHour: clampHour(parsed.closeHour),
          closeMinute: clampMinute(parsed.closeMinute),
          includeWeekends: !!parsed.includeWeekends,
          label: typeof parsed.label === "string" ? parsed.label : undefined,
        };
      }
    }
  } catch { /* noop */ }
  return { ...DEFAULT_CUSTOM_HOURS };
}
export async function saveCustomHours(h: CustomHours): Promise<void> {
  // Persists to both the legacy single-slot doc (for older readers) AND
  // updates the active preset's fields in the multi-preset bundle so
  // the two stores stay in sync while we migrate away from the v1 key.
  try {
    await AsyncStorage.setItem(CUSTOM_HOURS_KEY, JSON.stringify(h));
  } catch { /* noop */ }
  try {
    const bundle = await loadCustomPresetsBundle();
    const activeIdx = bundle.presets.findIndex((p) => p.id === bundle.activeId);
    if (activeIdx >= 0) {
      bundle.presets[activeIdx] = {
        ...bundle.presets[activeIdx],
        openHour: clampHour(h.openHour),
        openMinute: clampMinute(h.openMinute),
        closeHour: clampHour(h.closeHour),
        closeMinute: clampMinute(h.closeMinute),
        includeWeekends: !!h.includeWeekends,
        // Only overwrite the display name when the caller passed one —
        // otherwise editing hours would silently rename the preset.
        name: typeof h.label === "string" && h.label.trim().length
          ? h.label
          : bundle.presets[activeIdx].name,
      };
      await saveCustomPresetsBundle(bundle);
    }
  } catch { /* noop */ }
}

// ---------------------------------------------------------------------------
// Named custom presets — a trader can save multiple schedules and switch
// between them from one row. Shape lives in AsyncStorage as
// `ironlock.market_custom_presets.v1`.
// ---------------------------------------------------------------------------
export interface CustomPreset {
  id: string;
  name: string;
  openHour: number;
  openMinute: number;
  closeHour: number;
  closeMinute: number;
  includeWeekends: boolean;
}

interface CustomPresetsBundle {
  presets: CustomPreset[];
  activeId: string | null;
}

const CUSTOM_PRESETS_KEY = "ironlock.market_custom_presets.v1";
export const MAX_CUSTOM_PRESETS = 8;

function _uid(): string {
  // Preset IDs only need to be unique inside a single device. Cheap.
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// Seed a default preset from either the legacy v1 hours or the default.
async function _seedInitialPresets(): Promise<CustomPresetsBundle> {
  let seed: CustomPreset;
  try {
    const raw = await AsyncStorage.getItem(CUSTOM_HOURS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      seed = {
        id: _uid(),
        name: (typeof parsed?.label === "string" && parsed.label.trim().length ? parsed.label : "My Schedule").slice(0, 40),
        openHour: clampHour(parsed.openHour),
        openMinute: clampMinute(parsed.openMinute),
        closeHour: clampHour(parsed.closeHour),
        closeMinute: clampMinute(parsed.closeMinute),
        includeWeekends: !!parsed.includeWeekends,
      };
    } else {
      seed = {
        id: _uid(),
        name: "My Schedule",
        openHour: DEFAULT_CUSTOM_HOURS.openHour,
        openMinute: DEFAULT_CUSTOM_HOURS.openMinute,
        closeHour: DEFAULT_CUSTOM_HOURS.closeHour,
        closeMinute: DEFAULT_CUSTOM_HOURS.closeMinute,
        includeWeekends: DEFAULT_CUSTOM_HOURS.includeWeekends,
      };
    }
  } catch {
    seed = {
      id: _uid(),
      name: "My Schedule",
      openHour: DEFAULT_CUSTOM_HOURS.openHour,
      openMinute: DEFAULT_CUSTOM_HOURS.openMinute,
      closeHour: DEFAULT_CUSTOM_HOURS.closeHour,
      closeMinute: DEFAULT_CUSTOM_HOURS.closeMinute,
      includeWeekends: DEFAULT_CUSTOM_HOURS.includeWeekends,
    };
  }
  const bundle = { presets: [seed], activeId: seed.id };
  await saveCustomPresetsBundle(bundle);
  return bundle;
}

async function loadCustomPresetsBundle(): Promise<CustomPresetsBundle> {
  try {
    const raw = await AsyncStorage.getItem(CUSTOM_PRESETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.presets)) {
        const presets: CustomPreset[] = parsed.presets
          .map((p: any) => (
            typeof p?.id === "string" && typeof p?.name === "string"
              ? {
                id: p.id,
                name: String(p.name).slice(0, 40),
                openHour: clampHour(p.openHour),
                openMinute: clampMinute(p.openMinute),
                closeHour: clampHour(p.closeHour),
                closeMinute: clampMinute(p.closeMinute),
                includeWeekends: !!p.includeWeekends,
              }
              : null
          ))
          .filter(Boolean) as CustomPreset[];
        const activeId = presets.some((p) => p.id === parsed.activeId)
          ? parsed.activeId
          : presets[0]?.id ?? null;
        if (presets.length > 0) return { presets, activeId };
      }
    }
  } catch { /* noop */ }
  return _seedInitialPresets();
}

async function saveCustomPresetsBundle(b: CustomPresetsBundle): Promise<void> {
  try { await AsyncStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(b)); } catch { /* noop */ }
}

export async function loadCustomPresets(): Promise<{ presets: CustomPreset[]; activeId: string | null }> {
  return loadCustomPresetsBundle();
}

// Create a new preset. Returns the new preset's id.
export async function createCustomPreset(input: Partial<CustomPreset> & { name?: string }): Promise<CustomPreset | null> {
  const bundle = await loadCustomPresetsBundle();
  if (bundle.presets.length >= MAX_CUSTOM_PRESETS) return null;
  const p: CustomPreset = {
    id: _uid(),
    name: (input.name && input.name.trim().length ? input.name.trim() : `Preset ${bundle.presets.length + 1}`).slice(0, 40),
    openHour: clampHour(input.openHour ?? DEFAULT_CUSTOM_HOURS.openHour),
    openMinute: clampMinute(input.openMinute ?? DEFAULT_CUSTOM_HOURS.openMinute),
    closeHour: clampHour(input.closeHour ?? DEFAULT_CUSTOM_HOURS.closeHour),
    closeMinute: clampMinute(input.closeMinute ?? DEFAULT_CUSTOM_HOURS.closeMinute),
    includeWeekends: !!input.includeWeekends,
  };
  bundle.presets.push(p);
  bundle.activeId = p.id;
  await saveCustomPresetsBundle(bundle);
  return p;
}

// Rename a preset. Returns updated bundle.
export async function renameCustomPreset(id: string, name: string): Promise<void> {
  const bundle = await loadCustomPresetsBundle();
  const idx = bundle.presets.findIndex((p) => p.id === id);
  if (idx < 0) return;
  bundle.presets[idx] = { ...bundle.presets[idx], name: name.trim().slice(0, 40) || bundle.presets[idx].name };
  await saveCustomPresetsBundle(bundle);
}

// Delete a preset. If it was active, the next surviving preset takes over.
// The very last preset cannot be deleted — we always keep at least one so
// the "Custom" region always has something to render.
export async function deleteCustomPreset(id: string): Promise<{ presets: CustomPreset[]; activeId: string | null }> {
  const bundle = await loadCustomPresetsBundle();
  if (bundle.presets.length <= 1) return bundle;
  const remaining = bundle.presets.filter((p) => p.id !== id);
  const activeId = bundle.activeId === id ? remaining[0].id : bundle.activeId;
  const next = { presets: remaining, activeId };
  await saveCustomPresetsBundle(next);
  return next;
}

export async function setActiveCustomPreset(id: string): Promise<void> {
  const bundle = await loadCustomPresetsBundle();
  if (!bundle.presets.some((p) => p.id === id)) return;
  bundle.activeId = id;
  await saveCustomPresetsBundle(bundle);
}

export function presetToRegionInfo(p: CustomPreset): RegionInfo {
  return {
    id: "custom",
    label: p.name,
    flag: "⚙️",
    openHour: p.openHour,
    openMinute: p.openMinute,
    closeHour: p.closeHour,
    closeMinute: p.closeMinute,
    includeWeekends: p.includeWeekends,
  };
}


function clampHour(n: any): number { const x = Number(n) || 0; return Math.min(23, Math.max(0, Math.floor(x))); }
function clampMinute(n: any): number { const x = Number(n) || 0; return Math.min(59, Math.max(0, Math.floor(x))); }

// Resolve the effective RegionInfo (custom → merged with stored hours).
export async function getRegionInfo(region: MarketRegion): Promise<RegionInfo> {
  if (region === "custom") {
    return makeCustomRegion(await loadCustomHours());
  }
  return BASE_REGIONS[region];
}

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

export function computeMarketWindow(
  region: MarketRegion | RegionInfo,
  now: Date = new Date(),
): MarketWindow {
  const info: RegionInfo = typeof region === "string"
    ? (BASE_REGIONS[region as Exclude<MarketRegion, "custom">] ?? REGIONS.custom)
    : region;
  const includeWeekends = !!info.includeWeekends;
  const todayOpen = _atTime(now, info.openHour, info.openMinute);
  const todayClose = _atTime(now, info.closeHour, info.closeMinute);
  // Handle overnight schedules (e.g., 22:00 → 04:00) by treating close
  // as the next-day timestamp when close ≤ open.
  const overnight =
    info.closeHour < info.openHour ||
    (info.closeHour === info.openHour && info.closeMinute <= info.openMinute);
  const effectiveClose = overnight
    ? new Date(todayClose.getTime() + 24 * 60 * 60 * 1000)
    : todayClose;
  const weekend = !includeWeekends && _isWeekend(now);

  let status: MarketStatus;
  let nextOpen: Date;
  let nextClose: Date;

  if (weekend) {
    status = "weekend";
    const monday = _nextWeekday(now);
    nextOpen = _atTime(monday, info.openHour, info.openMinute);
    const nc = _atTime(monday, info.closeHour, info.closeMinute);
    nextClose = overnight ? new Date(nc.getTime() + 24 * 60 * 60 * 1000) : nc;
  } else if (now < todayOpen) {
    status = "pre_open";
    nextOpen = todayOpen;
    nextClose = effectiveClose;
  } else if (now >= todayOpen && now < effectiveClose) {
    status = "open";
    nextOpen = todayOpen;
    nextClose = effectiveClose;
  } else {
    status = "post_close";
    const nd = includeWeekends
      ? (() => { const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); return d; })()
      : _nextWeekday(now);
    nextOpen = _atTime(nd, info.openHour, info.openMinute);
    const nc = _atTime(nd, info.closeHour, info.closeMinute);
    nextClose = overnight ? new Date(nc.getTime() + 24 * 60 * 60 * 1000) : nc;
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
