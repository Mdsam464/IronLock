const BASE = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";

async function req<T = any>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = `${BASE}/api${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      detail = j.detail || JSON.stringify(j);
    } catch {}
    throw new Error(detail);
  }
  return res.json();
}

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
      whitelist_packages: string[];
      server_time: string;
    };

export const api = {
  serverTime: () => req<{ server_time: string; epoch_ms: number }>("/server-time"),
  registerDevice: (device_id?: string) =>
    req<{ device_id: string; new: boolean }>("/devices/register", {
      method: "POST",
      body: JSON.stringify({ device_id, platform: "android" }),
    }),
  lockStart: (body: {
    device_id: string;
    duration_seconds: number;
    categories: string[];
    custom_block_packages: string[];
    whitelist_packages: string[];
    confirmation: string;
  }) => req<any>("/lock/start", { method: "POST", body: JSON.stringify(body) }),
  lockStatus: (device_id: string) =>
    req<LockStatus>(`/lock/status?device_id=${encodeURIComponent(device_id)}`),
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
  randomQuote: () => req<{ quote: string }>("/quote/random"),
  presetBlocklist: () =>
    req<Record<string, { package?: string; name?: string; domain?: string }[]>>(
      "/blocklist/preset",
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
    }>(`/premium/pricing?currency=${currency}`),
  premiumStatus: (device_id: string) =>
    req<{ active: boolean; tier: string | null; status?: string; verified?: boolean }>(
      `/premium/status?device_id=${encodeURIComponent(device_id)}`,
    ),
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
    }),
};
