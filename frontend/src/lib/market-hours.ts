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
  openHour: number;     // 24h — interpreted in `timezone` (or device local if unset).
  openMinute: number;
  closeHour: number;
  closeMinute: number;
  // Weekdays are 1-5 (Mon–Fri). Weekends 0/6 are always closed.
  // If `includeWeekends` is true (custom regions only), the schedule
  // runs 7-days-a-week — useful for crypto, forex or 24/7 desks.
  includeWeekends?: boolean;
  // IANA timezone name (e.g. "America/New_York", "Asia/Tokyo"). When
  // present, open/close times are interpreted in this zone regardless of
  // the device clock — so a trader in Bangalore who follows the Tokyo
  // open still sees 09:00 JST as the correct market open. When absent,
  // times fall back to the device's local timezone.
  timezone?: string;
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
  // Optional IANA timezone. Empty/unset = device local time.
  timezone?: string;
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
  // Optional IANA timezone name. When set, the preset's open/close is
  // interpreted in this zone. Empty string / undefined = device local.
  timezone?: string;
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
                timezone: typeof p.timezone === "string" && p.timezone.length ? p.timezone : undefined,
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
    timezone: input.timezone && input.timezone.length ? input.timezone : undefined,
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

// Persist a new order for the preset chip row (drag-to-reorder). The
// caller supplies the full array in the new order — this function
// validates and swaps in one atomic write. Silently ignores any preset
// IDs not currently in the bundle.
export async function reorderCustomPresets(newOrder: CustomPreset[]): Promise<void> {
  const bundle = await loadCustomPresetsBundle();
  const knownIds = new Set(bundle.presets.map((p) => p.id));
  const cleaned = newOrder.filter((p) => knownIds.has(p.id));
  // Union with any presets the caller might have missed (defensive).
  const seen = new Set(cleaned.map((p) => p.id));
  for (const p of bundle.presets) if (!seen.has(p.id)) cleaned.push(p);
  bundle.presets = cleaned;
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
    timezone: p.timezone && p.timezone.length ? p.timezone : undefined,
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

// ---------------------------------------------------------------------------
// Timezone-aware variants — used when a RegionInfo carries an IANA `timezone`
// (e.g. a "Tokyo Open" preset should compute 09:00 in JST regardless of the
// user's device clock). We implement TZ conversion via `Intl.DateTimeFormat`
// so we don't need moment / luxon. Hermes/JSC on modern RN supports it.
// ---------------------------------------------------------------------------
function _tzOffsetMs(tz: string, at: Date): number {
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    const parts = dtf.formatToParts(at);
    const m: any = {};
    for (const p of parts) if (p.type !== "literal") m[p.type] = parseInt(p.value, 10);
    // Guard the boundary: `hour` sometimes formats as "24" for midnight.
    const hh = m.hour === 24 ? 0 : m.hour;
    const asUtc = Date.UTC(m.year, m.month - 1, m.day, hh, m.minute, m.second);
    return asUtc - at.getTime();
  } catch {
    return 0;
  }
}

function _atTimeInTz(baseDate: Date, tz: string | undefined, h: number, m: number): Date {
  if (!tz) return _atTime(baseDate, h, m);
  try {
    // Extract Y/M/D of baseDate as it reads in `tz`.
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric", month: "2-digit", day: "2-digit",
    });
    const parts = dtf.formatToParts(baseDate);
    const map: any = {};
    for (const p of parts) if (p.type !== "literal") map[p.type] = parseInt(p.value, 10);
    // Treat (Y,M,D,h,m) as if it were UTC, then subtract `tz` offset at
    // that instant to arrive at the actual UTC ms. Two-step because
    // DST-transition days can shift the offset by ±1h between the naive
    // UTC guess and the true local moment.
    const naiveUtc = Date.UTC(map.year, map.month - 1, map.day, h, m, 0, 0);
    const provisional = new Date(naiveUtc);
    const offset = _tzOffsetMs(tz, provisional);
    return new Date(naiveUtc - offset);
  } catch {
    return _atTime(baseDate, h, m);
  }
}

function _isWeekendInTz(d: Date, tz?: string): boolean {
  if (!tz) return _isWeekend(d);
  try {
    const wd = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(d);
    return wd === "Sat" || wd === "Sun";
  } catch {
    return _isWeekend(d);
  }
}

function _nextWeekdayInTz(from: Date, tz?: string): Date {
  if (!tz) return _nextWeekday(from);
  // Walk day-by-day until it's a weekday in `tz`. Return the resulting
  // Date object (its wall-clock components inside `_atTimeInTz` will be
  // derived, so we don't need to floor to midnight here).
  let d = from;
  for (let i = 0; i < 8; i++) {
    d = new Date(d.getTime() + 24 * 60 * 60 * 1000);
    if (!_isWeekendInTz(d, tz)) return d;
  }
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
  const tz = info.timezone;
  // Timezone-aware "today's open/close" — when the preset carries a
  // timezone (e.g. "Asia/Tokyo") the hours are interpreted in that zone
  // regardless of the device clock. Falls back to device-local otherwise.
  const todayOpen = _atTimeInTz(now, tz, info.openHour, info.openMinute);
  const todayClose = _atTimeInTz(now, tz, info.closeHour, info.closeMinute);
  // Handle overnight schedules (e.g., 22:00 → 04:00) by treating close
  // as the next-day timestamp when close ≤ open.
  const overnight =
    info.closeHour < info.openHour ||
    (info.closeHour === info.openHour && info.closeMinute <= info.openMinute);
  const effectiveClose = overnight
    ? new Date(todayClose.getTime() + 24 * 60 * 60 * 1000)
    : todayClose;
  const weekend = !includeWeekends && _isWeekendInTz(now, tz);

  let status: MarketStatus;
  let nextOpen: Date;
  let nextClose: Date;

  if (weekend) {
    status = "weekend";
    const monday = _nextWeekdayInTz(now, tz);
    nextOpen = _atTimeInTz(monday, tz, info.openHour, info.openMinute);
    const nc = _atTimeInTz(monday, tz, info.closeHour, info.closeMinute);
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
      ? new Date(now.getTime() + 24 * 60 * 60 * 1000)
      : _nextWeekdayInTz(now, tz);
    nextOpen = _atTimeInTz(nd, tz, info.openHour, info.openMinute);
    const nc = _atTimeInTz(nd, tz, info.closeHour, info.closeMinute);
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

export function humanTime(d: Date, tz?: string): string {
  return d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz,
  });
}

export function humanDay(d: Date, ref: Date = new Date(), tz?: string): string {
  const dayMs = 24 * 60 * 60 * 1000;
  // Compare calendar days IN the target tz (or device local) so that
  // "today"/"tomorrow" flip at midnight in the market's timezone, not the
  // user's — matters for a Tokyo trader in NYC checking their Vault.
  const dayKey = (t: Date) => {
    if (!tz) { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); }
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(t);
    const map: any = {};
    for (const p of parts) if (p.type !== "literal") map[p.type] = parseInt(p.value, 10);
    return Date.UTC(map.year, map.month - 1, map.day);
  };
  const diff = Math.round((dayKey(d) - dayKey(ref)) / dayMs);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long", timeZone: tz });
}
