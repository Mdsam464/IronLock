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
}

export function defaultSmartConfig(): SmartTradingConfig {
  return {
    version: 1,
    apps: BROKERS.slice(0, 4).map((b) => b.id),
    blockSites: true,
    dailyTradeLimit: 3,
    strictMode: false,
  };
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
