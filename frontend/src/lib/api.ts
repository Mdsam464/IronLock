import { storage } from "@/src/utils/storage";
import { addBreadcrumb } from "@/src/lib/crash-reporter";
import { authFetch } from "@/src/lib/auth";
import type { Setup } from "@/src/lib/setup-model";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";
const DEVICE_TOKEN_KEY = "ironlock_device_token";

// ---------- token cache (in-memory + SecureStore) ----------
let _cachedDeviceToken: string | null = null;

async function getDeviceToken(): Promise<string | null> {
  if (_cachedDeviceToken) return _cachedDeviceToken;
  const t = await storage.secureGet(DEVICE_TOKEN_KEY, "");
  if (typeof t === "string" && t.length > 20) {
    _cachedDeviceToken = t;
    return t;
  }
  return null;
}

async function setDeviceToken(token: string): Promise<void> {
  _cachedDeviceToken = token;
  await storage.secureSet(DEVICE_TOKEN_KEY, token);
}

export async function clearDeviceToken(): Promise<void> {
  _cachedDeviceToken = null;
  try { await storage.secureRemove(DEVICE_TOKEN_KEY); } catch {}
}

// ---------- low-level request helper ----------
interface ReqOpts extends RequestInit {
  // If false, skip auto Authorization header (used by /devices/register itself).
  auth?: boolean;
  // Internal: signals a retry after a token refresh; prevents infinite loop.
  _retry?: boolean;
}

async function req<T = any>(path: string, init: ReqOpts = {}): Promise<T> {
  const url = `${BASE}/api${path}`;
  const authOn = init.auth !== false;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string>) || {}),
  };
  if (authOn) {
    const tok = await getDeviceToken();
    if (tok) headers["Authorization"] = `Bearer ${tok}`;
  }
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch (e) {
    addBreadcrumb(`api ${init.method ?? "GET"} ${path} → network-error`);
    throw e;
  }
  if (res.status === 401 && authOn && !init._retry) {
    // Token expired/missing — try to re-register the device once, then retry.
    const refreshed = await tryRefreshDeviceToken();
    if (refreshed) {
      return req<T>(path, { ...init, _retry: true });
    }
  }
  if (!res.ok) {
    let detail: any = `HTTP ${res.status}`;
    let rawDetail: any = null;
    try {
      const j = await res.json();
      rawDetail = j?.detail ?? j;
      detail = typeof rawDetail === "string" ? rawDetail : JSON.stringify(rawDetail);
    } catch {}
    addBreadcrumb(`api ${init.method ?? "GET"} ${path} → ${res.status} ${String(detail).slice(0, 80)}`);
    const err: any = new Error(String(detail));
    err.status = res.status;
    err.detail = rawDetail; // structured FastAPI detail (may be dict)
    throw err;
  }
  addBreadcrumb(`api ${init.method ?? "GET"} ${path} → ${res.status}`);
  // Defensive: read text first, then parse. Some middleboxes (Cloudflare
  // WAF, captive-portal DNS, mis-configured ingress) return HTML with a
  // 200 OK, which would throw a cryptic "Unexpected character: <" from
  // res.json(). Surface a useful error instead.
  const text = await res.text();
  const ct = res.headers.get("content-type") || "";
  if (!text) return undefined as any;
  const looksJson = ct.includes("application/json") || text.trimStart().startsWith("{") || text.trimStart().startsWith("[");
  if (!looksJson) {
    addBreadcrumb(`api ${init.method ?? "GET"} ${path} → non-json body (${ct}) "${text.slice(0, 80)}"`);
    const err: any = new Error(
      `Server returned an invalid response (${res.status}). Please check your connection and try again.`,
    );
    err.status = res.status;
    err.rawBody = text.slice(0, 200);
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    addBreadcrumb(`api ${init.method ?? "GET"} ${path} → json-parse-fail "${text.slice(0, 80)}"`);
    const err: any = new Error("Could not read server response. Please try again.");
    err.status = res.status;
    err.rawBody = text.slice(0, 200);
    throw err;
  }
}

// Admin endpoints use the Google-session (user) JWT, not the device token.
// A device token's `sub` claim is a UUID that has no matching row in the
// users collection, so those endpoints would 401 or 403 by design.
async function adminReq<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string>) || {}),
  };
  const res = await authFetch(`/api${path}`, { ...init, headers });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      detail = j.detail || JSON.stringify(j);
    } catch {}
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

async function tryRefreshDeviceToken(): Promise<boolean> {
  try {
    const did = await storage.secureGet("ironlock_device_id", "");
    if (typeof did !== "string" || did.length < 8) return false;
    const r = await fetch(`${BASE}/api/devices/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_id: did, platform: "android" }),
    });
    if (!r.ok) return false;
    const j = await r.json();
    if (j?.device_token) {
      await setDeviceToken(j.device_token);
      return true;
    }
  } catch {}
  return false;
}

// ---------- Types ----------
export type LockStatus =
  | { active: false; just_completed?: boolean; server_time: string }
  | {
      active: true;
      session_id: string;
      remaining_seconds: number;
      duration_seconds: number;
      ends_at: string;
      started_at: string;
      categories: string[];
      custom_block_packages: string[];
      custom_block_domains?: string[];
      whitelist_packages: string[];
      server_time: string;
    };

// ---------- Public API ----------
export const api = {
  getOnboardingSetup: (device_id: string) => req<{ setup: Setup | null; updated_at: string | null }>(`/onboarding/setup?device_id=${encodeURIComponent(device_id)}`),
  saveOnboardingSetup: (device_id: string, setup: Setup) => req<{ setup: Setup; updated_at: string }>("/onboarding/setup", { method: "PUT", body: JSON.stringify({ device_id, setup }) }),
  serverTime: () =>
    req<{ server_time: string; epoch_ms: number }>("/server-time", { auth: false }),

  appVersionGate: (platform: string, version: string) =>
    req<{
      status: "current" | "outdated" | "blocked";
      min_version: string;
      latest_version: string;
      update_url: string | null;
      message: string | null;
      current_version: string;
    }>(
      `/app-version-gate?platform=${encodeURIComponent(platform)}&version=${encodeURIComponent(version)}`,
      { auth: false },
    ),

  adminWhoami: () => adminReq<{ is_admin: boolean; email: string | null }>("/admin/whoami"),

  adminGetVersionGate: () =>
    adminReq<{
      android: { min_version: string; latest_version: string; update_url: string | null; message: string | null };
      ios:     { min_version: string; latest_version: string; update_url: string | null; message: string | null };
      updated_at?: string;
      updated_by?: string;
    }>("/admin/version-gate"),

  adminSetVersionGate: (payload: {
    android_min_version?: string;
    android_latest_version?: string;
    android_update_url?: string | null;
    android_message?: string | null;
    ios_min_version?: string;
    ios_latest_version?: string;
    ios_update_url?: string | null;
    ios_message?: string | null;
  }) =>
    adminReq<{
      ok: boolean;
      updated_by: string;
      config: {
        android: { min_version: string; latest_version: string; update_url: string | null; message: string | null };
        ios:     { min_version: string; latest_version: string; update_url: string | null; message: string | null };
      };
    }>("/admin/version-gate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  adminBusinessMetrics: (currency: "usd" | "inr" | "eur" | "gbp" = "usd") =>
    adminReq<{
      generated_at: string;
      currency: string;
      totals: {
        premium_users: number;
        trials_active: number;
        trials_expiring_7d: number;
        active_paid: number;
        canceled_active: number;
        grace: number;
        on_hold: number;
        paused: number;
        expired: number;
        revoked: number;
        lifetime: number;
      };
      revenue: {
        mrr_minor: number;
        mrr_display: string;
        arr_minor: number;
        arr_display: string;
        note: string;
      };
      conversion: {
        trial_to_paid_30d_pct: number | null;
        trials_started_30d: number;
        trials_converted_30d: number;
      };
      churn: {
        churn_30d_pct: number | null;
        churned_30d: number;
        active_30d_ago: number;
      };
      by_tier: Record<string, number>;
      by_tier_state: Record<string, Record<string, number>>;
    }>(`/admin/business-metrics?currency=${currency}`),

  // ---- Broadcast push notifications (admin only) ----
  adminBroadcastAudience: () =>
    adminReq<{ eligible_devices: number }>("/admin/broadcast-audience"),

  adminBroadcastPush: (payload: {
    title: string;
    body: string;
    deeplink?: string;
    dry_run?: boolean;
  }) =>
    adminReq<{
      ok: boolean;
      eligible_devices: number;
      success_count: number;
      failure_count: number;
      invalid_tokens_pruned: number;
      sent_by?: string;
      dry_run?: boolean;
      note?: string;
    }>("/admin/broadcast-push", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  adminBroadcastHistory: (limit = 20) =>
    adminReq<{
      items: Array<{
        id: string;
        created_at: string;
        sent_by: string;
        title: string;
        body: string;
        deeplink: string | null;
        eligible_devices: number;
        success_count: number;
        failure_count: number;
        invalid_tokens_pruned: number;
      }>;
    }>(`/admin/broadcast-history?limit=${limit}`),

  registerDevice: async (device_id?: string) => {
    // /devices/register is the ONE endpoint that doesn't require a token —
    // it issues one. We persist the token immediately so subsequent calls work.
    const r = await req<{ device_id: string; new: boolean; device_token: string }>(
      "/devices/register",
      {
        method: "POST",
        body: JSON.stringify({ device_id, platform: "android" }),
        auth: false,
      },
    );
    if (r.device_token) await setDeviceToken(r.device_token);
    return r;
  },

  lockStart: (body: {
    device_id: string;
    duration_seconds: number;
    categories: string[];
    custom_block_packages: string[];
    custom_block_domains?: string[];
    whitelist_packages: string[];
    confirmation: string;
  }) => req<any>("/lock/start", { method: "POST", body: JSON.stringify(body) }),
  lockStatus: (device_id: string, signal?: AbortSignal) =>
    req<LockStatus>(`/lock/status?device_id=${encodeURIComponent(device_id)}`, { signal }),
  lockExtend: (device_id: string, extra_seconds: number) =>
    req<{ ok: boolean; new_ends_at: string }>(
      `/lock/extend?device_id=${encodeURIComponent(device_id)}&extra_seconds=${extra_seconds}`,
      { method: "POST" },
    ),
  stats: (device_id: string) =>
    req<{
      device_id: string;
      total_focus_seconds: number;
      sessions_completed: number;
      longest_session_seconds: number;
    }>(`/stats?device_id=${encodeURIComponent(device_id)}`),
  randomQuote: () => req<{ quote: string }>("/quote/random", { auth: false }),
  presetBlocklist: () =>
    req<Record<string, { package?: string; name?: string; domain?: string }[]>>(
      "/blocklist/preset",
      { auth: false },
    ),
  getWhitelist: (device_id: string) =>
    req<{ device_id: string; packages: string[] }>(
      `/whitelist?device_id=${encodeURIComponent(device_id)}`,
    ),
  setWhitelist: (device_id: string, packages: string[]) =>
    req<{ ok: boolean; packages: string[] }>("/whitelist", {
      method: "POST",
      body: JSON.stringify({ device_id, packages }),
    }),
  getBlocklist: (device_id: string) =>
    req<{ device_id: string; categories: string[]; custom_packages: string[] }>(
      `/blocklist?device_id=${encodeURIComponent(device_id)}`,
    ),
  setBlocklist: (device_id: string, categories: string[], custom_packages: string[]) =>
    req<{ ok: boolean }>("/blocklist", {
      method: "POST",
      body: JSON.stringify({ device_id, categories, custom_packages }),
    }),
  pricing: (currency: "inr" | "usd") =>
    req<{
      currency: string;
      symbol: string;
      plans: {
        tier: "monthly" | "annual" | "lifetime";
        label: string;
        amount_minor: number;
        amount_display: string;
        billing: string;
        badge?: string;
      }[];
      day_passes?: {
        tier: "day1" | "day3" | "day7";
        label: string;
        duration_days: number;
        amount_minor: number;
        amount_display: string;
        product_id: string;
      }[];
    }>(`/premium/pricing?currency=${currency}`, { auth: false }),
  premiumStatus: (device_id: string) =>
    req<{
      active: boolean;
      tier: string | null;
      status?: string;
      verified?: boolean;
      current_period_end?: string | null;
      is_trial?: boolean;
      trial_available?: boolean;
      trial_consumed?: boolean;
      is_trial_expired?: boolean;
      trial_started_at?: string | null;
      trial_ends_at?: string | null;
      trial_consumed_at?: string | null;
    }>(
      `/premium/status?device_id=${encodeURIComponent(device_id)}`,
    ),

  // Grants the first-timer full-premium trial. Called from the intent
  // picker after the user picks trading / productivity / both.
  // `install_fingerprint` is a hashed ANDROID_ID captured natively — it
  // survives uninstall/reinstall so the backend can refuse a second
  // trial to the same physical device. Null on Expo Go / web preview.
  trialOffer: () => req<{ offer: "onboarding_7d"; days: number; auto_renews: boolean; server_time: string; estimated_end: string }>("/trial/offer", { auth: false }),
  trialStart: (device_id: string, intent: string | null, install_fingerprint?: string | null, offer?: "onboarding_7d") =>
    req<{
      ok: boolean;
      created: boolean;
      tier: string | null;
      status: string | null;
      trial_started_at: string | null;
      trial_consumed_at: string | null;
      current_period_end?: string | null;
      reason?: string;
      // Set to true when the backend blocked a re-trial because this
      // fingerprint has already been used. Client should route to paywall.
      fingerprint_reused?: boolean;
    }>("/trial/start", {
      method: "POST",
      body: JSON.stringify({ device_id, intent, install_fingerprint: install_fingerprint || null, ...(offer ? { offer } : {}) }),
    }),
  googlePlayVerify: (body: {
    device_id: string;
    product_id: string;
    purchase_token: string;
    is_subscription: boolean;
    receipt_dump?: Record<string, unknown>;
    original_json?: string;
    signature?: string;
  }) =>
    req<{ ok: boolean; verified: boolean; signature_verified: boolean | null; tier: string; current_period_end: string | null }>(
      "/premium/google-play-verify",
      { method: "POST", body: JSON.stringify(body) },
    ),
  // Record a client-confirmed Apple/RevenueCat subscription server-side
  // (iOS). Requires auth (sign-in is enforced before iOS purchases).
  appleEntitlement: (body: {
    device_id: string;
    tier: string;
    product_id?: string;
    is_trial?: boolean;
    expires_at?: string | null;
    rc_app_user_id?: string | null;
  }) =>
    req<{ ok: boolean; tier: string; current_period_end: string | null; is_trial: boolean }>(
      "/premium/apple-entitlement",
      { method: "POST", body: JSON.stringify(body) },
    ),
  linkAccount: (device_id: string, email: string) =>
    req<{ ok: boolean; email: string }>("/account/link", {
      method: "POST",
      body: JSON.stringify({ device_id, email }),
    }),
  deleteAccount: (device_id: string) =>
    req<{ ok: boolean; deleted: Record<string, number> }>("/account/delete", {
      method: "POST",
      body: JSON.stringify({ device_id, confirm: "DELETE" }),
    }),
  webDeleteRequest: (body: { email?: string; device_id?: string; note?: string }) =>
    req<{ ok: boolean; message: string }>("/account/web-delete-request", {
      method: "POST",
      body: JSON.stringify(body),
      auth: false,
    }),

  // ---- Push notifications ----
  pushHealth: () =>
    req<{ fcm_available: boolean }>("/push/health", { auth: false }),
  pushRegister: (body: { device_id: string; fcm_token: string; platform?: string; topics?: string[] }) =>
    req<{ registered: boolean; topics_subscribed: string[]; push_settings: PushSettings }>(
      "/push/register",
      { method: "POST", body: JSON.stringify(body) },
    ),
  pushTopic: (body: { device_id: string; topic: string; subscribe: boolean }) =>
    req<{ topic: string; subscribed: boolean; success_count: number; failure_count: number }>(
      "/push/topic",
      { method: "POST", body: JSON.stringify(body) },
    ),
  pushSettingsGet: (device_id: string) =>
    req<{ push_settings: PushSettings }>(`/push/settings?device_id=${encodeURIComponent(device_id)}`),
  pushSettingsUpdate: (device_id: string, patch: Partial<PushSettings>) =>
    req<{ push_settings: PushSettings }>("/push/settings", {
      method: "POST",
      body: JSON.stringify({ device_id, ...patch }),
    }),

  // ---- AdMob rewarded ads ----
  adsCreateRewardClaim: (device_id: string) =>
    req<{ nonce: string; device_id: string; reward_seconds: number; expires_at: string }>(
      "/ads/reward-claim",
      { method: "POST", body: JSON.stringify({ device_id }) },
    ),
  adsRewardStatus: (device_id: string, nonce: string) =>
    req<{
      status: "pending" | "credited" | "expired" | "unknown";
      reward_seconds: number;
      hard_lock_credit_seconds: number;
      expires_at: string | null;
    }>(
      `/ads/reward-status?device_id=${encodeURIComponent(device_id)}&nonce=${encodeURIComponent(nonce)}`,
    ),

  // ---- Trading streak (Vault widget) ----
  lockStreak: (device_id: string, tz_offset_minutes = 0) =>
    req<{
      clean_sessions_week: number;
      clean_sessions_today: number;
      current_streak_days: number;
      server_time: string;
    }>(
      `/lock/streak?device_id=${encodeURIComponent(device_id)}&tz_offset_minutes=${tz_offset_minutes}`,
    ),

  // ---- Lock tier / entitlements (Soft-Hard split) ----
  lockEntitlements: (device_id: string) =>
    req<{
      tier: "premium" | "free" | "unenforced";
      soft_lock_max_seconds: number | null;
      hard_lock_credit_seconds: number;
      max_lock_seconds: number | null;
      ads_per_credit_hour: number;
      enforce_soft_lock: boolean;
    }>(`/lock/entitlements?device_id=${encodeURIComponent(device_id)}`),

  // ---- User feedback / suggestions ----
  submitFeedback: (payload: {
    device_id: string;
    category: "suggestion" | "bug" | "praise" | "other";
    message: string;
    contact_email?: string | null;
    app_version?: string | null;
    platform?: string | null;
  }) =>
    req<{ ok: boolean; id: string }>("/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  // ---- Smart Features: Broker Circuit Breaker (Trader Pro) ----
  smartBrokerStatus: (device_id: string) =>
    req<BrokerStatus>(`/smart/broker/status?device_id=${encodeURIComponent(device_id)}`),
  smartBrokerConnect: (body: { device_id: string; broker: string; key_id: string; secret_key: string; paper: boolean }) =>
    req<BrokerStatus>("/smart/broker/connect", { method: "POST", body: JSON.stringify(body) }),
  smartZerodhaLoginUrl: (device_id: string, return_url: string) =>
    req<{ login_url: string }>(
      `/smart/broker/zerodha/login-url?device_id=${encodeURIComponent(device_id)}&return_url=${encodeURIComponent(return_url)}`,
    ),
  smartBrokerDisconnect: (device_id: string) =>
    req<{ ok: boolean }>("/smart/broker/disconnect", {
      method: "POST",
      body: JSON.stringify({ device_id, broker: "", key_id: "", secret_key: "", paper: true }),
    }),
  smartCircuitConfigGet: (device_id: string) =>
    req<{ config: CircuitConfig }>(`/smart/circuit/config?device_id=${encodeURIComponent(device_id)}`),
  smartCircuitConfigPut: (device_id: string, patch: Partial<CircuitConfig>) =>
    req<{ config: CircuitConfig }>("/smart/circuit/config", {
      method: "PUT",
      body: JSON.stringify({ device_id, ...patch }),
    }),
  smartCircuitSync: (device_id: string) =>
    req<CircuitSnapshot>("/smart/circuit/sync", {
      method: "POST",
      body: JSON.stringify({ device_id, broker: "", key_id: "", secret_key: "", paper: true }),
    }),
  smartCircuitPanic: (device_id: string) =>
    req<CircuitSnapshot>("/smart/circuit/panic", {
      method: "POST",
      body: JSON.stringify({ device_id, broker: "", key_id: "", secret_key: "", paper: true }),
    }),
};

export type BrokerStatus = {
  connected: boolean;
  broker: string | null;
  paper?: boolean;
  live_supported?: boolean;
  account_masked?: string | null;
  key_masked?: string | null;
  last_error?: string | null;
  connected_at?: string | null;
};

export type CircuitConfig = {
  enabled: boolean;
  max_daily_drawdown_pct: number | null;
  max_round_trips_per_hour: number | null;
};

export type CircuitSnapshot = {
  server_time: string;
  broker: string;
  paper: boolean;
  account: { equity: number; last_equity: number; cash: number; currency: string; status: string | null };
  metrics: {
    daily_pnl_pct: number | null;
    round_trips_last_hour: number;
    open_positions: number;
    open_orders: number;
  };
  market: { is_open: boolean; next_close: string | null };
  config: CircuitConfig;
  breaker: {
    tripped: boolean;
    reason: string | null;
    detail: string | null;
    tripped_at: string | null;
    cooloff_until: string | null;
    seconds_until_close: number;
    canceled_orders_total: number;
    canceled_now: number;
  };
};

export type PushSettings = {
  lock_reminders: boolean;
  streak_nudges: boolean;
  trial_reminders: boolean;
  promotional: boolean;
};
