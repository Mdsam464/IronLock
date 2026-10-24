// Smart Trading Lock — config + helpers.
//
// A trader sets these rules while calm: which broker apps/sites to seal,
// a daily trade limit (self-tracked), and a strict mode that prevents
// casual overrides. The actual blocking is performed by the existing
// server-authoritative Nuclear lock engine (via /lock-setup) — this
// module only owns the *configuration* and the self-tracked trade count.
import AsyncStorage from "@react-native-async-storage/async-storage";

// Popular brokers / trading apps. `id` is the Android package name so the
// native blocker can seal the exact app the user selected. This set is a
// curated subset of the backend PRESET_BLOCKLIST "trading" category; the
// server category still covers the long tail + browser/store lockdown.
export interface Broker {
  id: string;
  name: string;
  domains: string[];
}

export const BROKERS: Broker[] = [
  { id: "com.robinhood.android", name: "Robinhood", domains: ["robinhood.com"] },
  { id: "com.zerodha.kite3", name: "Zerodha Kite", domains: ["zerodha.com", "kite.zerodha.com"] },
  { id: "com.nextbillion.groww", name: "Groww", domains: ["groww.in"] },
  { id: "in.upstox.app", name: "Upstox", domains: ["upstox.com"] },
  { id: "com.msf.angelmobile", name: "Angel One", domains: ["angelone.in"] },
  { id: "com.coinbase.android", name: "Coinbase", domains: ["coinbase.com"] },
  { id: "com.binance.dev", name: "Binance", domains: ["binance.com"] },
  { id: "org.dayup.stocks", name: "Webull", domains: ["webull.com"] },
  { id: "com.trading212.app", name: "Trading 212", domains: ["trading212.com"] },
  { id: "com.tradingview.tradingviewapp", name: "TradingView", domains: ["tradingview.com"] },
  { id: "com.fivepaisa.trade", name: "5paisa", domains: ["5paisa.com"] },
  { id: "com.dhan.live", name: "Dhan", domains: ["dhan.co"] },
];

export const brokerName = (id: string) => BROKERS.find((b) => b.id === id)?.name ?? id;
export const brokerDomains = (ids: string[]): string[] =>
  Array.from(new Set(ids.flatMap((id) => BROKERS.find((b) => b.id === id)?.domains ?? [])));

export interface SmartTradingConfig {
  version: 1;
  apps: string[]; // selected broker package ids
  blockSites: boolean; // also seal broker websites (via trading category)
  dailyTradeLimit: number; // self-tracked
  strictMode: boolean; // prevents casual overrides when ON
  impulseSeconds: number; // default Impulse Break length (60 | 300 | 900)
  impulseBreathing: boolean; // show the breathing animation
  impulsePrompts: boolean; // show rotating grounding prompts
  impulseGuardApps: boolean; // native: pause when a broker app is opened (no lock)
  plannedSessions: number; // planned trading sessions per day
  timeBudgetMin: number; // daily minutes budget in trading apps (0 = off)
  stopTime: string | null; // "HH:MM" personal stop-trading time (null = off)
}

export const IMPULSE_DURATIONS = [60, 300, 900] as const;

export function defaultSmartConfig(): SmartTradingConfig {
  return {
    version: 1,
    apps: BROKERS.slice(0, 4).map((b) => b.id),
    blockSites: true,
    dailyTradeLimit: 3,
    strictMode: false,
    impulseSeconds: 60,
    impulseBreathing: true,
    impulsePrompts: true,
    impulseGuardApps: true,
    plannedSessions: 3,
    timeBudgetMin: 60,
    stopTime: null,
  };
}

export const MIN_SESSIONS = 1;
export const MAX_SESSIONS = 10;
export const clampSessions = (n: number) => Math.min(MAX_SESSIONS, Math.max(MIN_SESSIONS, Math.floor(Number(n) || 0)));

// Daily minutes budget steps (0 means "off").
export const TIME_BUDGET_OPTIONS = [0, 30, 60, 90, 120, 180] as const;

export function normalizeStopTime(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${h.toString().padStart(2, "0")}:${min.toString().padStart(2, "0")}`;
}

const CONFIG_KEY = "ironlock.smart_trading.v1";

export async function loadSmartConfig(): Promise<SmartTradingConfig> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SmartTradingConfig>;
      const d = defaultSmartConfig();
      return {
        version: 1,
        apps: Array.isArray(p.apps) ? p.apps.filter((a) => typeof a === "string") : d.apps,
        blockSites: typeof p.blockSites === "boolean" ? p.blockSites : d.blockSites,
        dailyTradeLimit: clampLimit(p.dailyTradeLimit ?? d.dailyTradeLimit),
        strictMode: !!p.strictMode,
        impulseSeconds: (IMPULSE_DURATIONS as readonly number[]).includes(Number(p.impulseSeconds))
          ? Number(p.impulseSeconds)
          : d.impulseSeconds,
        impulseBreathing: typeof p.impulseBreathing === "boolean" ? p.impulseBreathing : d.impulseBreathing,
        impulsePrompts: typeof p.impulsePrompts === "boolean" ? p.impulsePrompts : d.impulsePrompts,
        impulseGuardApps: typeof p.impulseGuardApps === "boolean" ? p.impulseGuardApps : d.impulseGuardApps,
        plannedSessions: clampSessions(p.plannedSessions ?? d.plannedSessions),
        timeBudgetMin: (TIME_BUDGET_OPTIONS as readonly number[]).includes(Number(p.timeBudgetMin))
          ? Number(p.timeBudgetMin)
          : d.timeBudgetMin,
        stopTime: normalizeStopTime(p.stopTime) ?? (p.stopTime === null ? null : d.stopTime),
      };
    }
  } catch {
    /* fall through to default */
  }
  return defaultSmartConfig();
}

export async function saveSmartConfig(cfg: SmartTradingConfig): Promise<void> {
  try {
    await AsyncStorage.setItem(
      CONFIG_KEY,
      JSON.stringify({ ...cfg, dailyTradeLimit: clampLimit(cfg.dailyTradeLimit) }),
    );
  } catch {
    /* non-fatal */
  }
}

// First-run seed: if the user already configured their brokers / trade
// limit during onboarding, carry those choices into the hub instead of
// the generic defaults. Only runs when nothing is stored yet.
export async function ensureSmartConfig(
  seed?: { apps?: string[]; dailyTradeLimit?: number },
): Promise<SmartTradingConfig> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_KEY);
    if (raw) return loadSmartConfig();
  } catch {
    /* fall through to seed */
  }
  const d = defaultSmartConfig();
  const seededApps = (seed?.apps || []).filter((id) => BROKERS.some((b) => b.id === id));
  const cfg: SmartTradingConfig = {
    ...d,
    apps: seededApps.length ? seededApps : d.apps,
    dailyTradeLimit: clampLimit(seed?.dailyTradeLimit ?? d.dailyTradeLimit),
  };
  await saveSmartConfig(cfg);
  return cfg;
}

export const MIN_TRADE_LIMIT = 1;
export const MAX_TRADE_LIMIT = 50;
export function clampLimit(n: number): number {
  const x = Math.floor(Number(n) || 0);
  return Math.min(MAX_TRADE_LIMIT, Math.max(MIN_TRADE_LIMIT, x));
}

// ---------------------------------------------------------------------------
// Self-tracked daily trade count. We intentionally share the SAME storage key
// used by the "My Goals & Rules" screen so the two surfaces stay in sync.
// ---------------------------------------------------------------------------
export function tradeKey(d: Date = new Date()): string {
  return `ironlock.trade-goal.${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export async function getTradeCount(): Promise<number> {
  try {
    return Number(await AsyncStorage.getItem(tradeKey())) || 0;
  } catch {
    return 0;
  }
}

export async function setTradeCount(n: number): Promise<number> {
  const next = Math.max(0, Math.floor(n));
  try {
    await AsyncStorage.setItem(tradeKey(), String(next));
  } catch {
    /* non-fatal */
  }
  return next;
}

// Seconds from now until the next local midnight — used by the
// "lock trading apps for the rest of the day" trigger.
export function secondsUntilLocalMidnight(now: Date = new Date()): number {
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return Math.max(60, Math.floor((midnight.getTime() - now.getTime()) / 1000));
}

// ---------------------------------------------------------------------------
// Impulse Break content — a pause between an emotional urge and an action.
// NOT marketed as a guaranteed way to prevent losses.
// ---------------------------------------------------------------------------
export const GROUNDING_PROMPTS: string[] = [
  "Unclench your jaw. Drop your shoulders.",
  "Feel your feet on the floor.",
  "Notice five things you can see around you.",
  "Name the emotion you're feeling right now.",
  "Nothing in the market needs you this second.",
  "The setup will still be there after this breath.",
];

export const REFLECTION_QUESTIONS: string[] = [
  "Am I following my plan, or chasing a loss?",
  "Is this a setup I planned, or an urge to act?",
  "Will I be glad I did this in an hour?",
  "Am I trading the market, or my emotions?",
  "What am I actually feeling — FOMO, boredom, revenge?",
];

export function impulseLabel(seconds: number): string {
  if (seconds >= 3600) return `${Math.round(seconds / 3600)} hr`;
  if (seconds >= 60) return `${Math.round(seconds / 60)} min`;
  return `${seconds} sec`;
}

// Short reminders of the trader's own rules, shown during the break.
export function buildRuleReminders(cfg: SmartTradingConfig, marketLabel?: string): string[] {
  const out: string[] = [];
  out.push(`Your daily limit: ${cfg.dailyTradeLimit} trade${cfg.dailyTradeLimit === 1 ? "" : "s"}`);
  if (marketLabel) out.push(`Trading window: ${marketLabel}`);
  if (cfg.apps.length) out.push(`${cfg.apps.length} broker${cfg.apps.length === 1 ? "" : "s"} sealed during locks`);
  if (cfg.strictMode) out.push("Strict Mode is ON — no casual overrides");
  return out;
}
