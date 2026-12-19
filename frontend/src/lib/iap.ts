// Google Play Billing wrapper around expo-iap.
// Gracefully degrades in Expo Go preview (no native IAP module available).
import { Platform } from "react-native";

export const PRODUCT_IDS = {
  monthly: "ironlock_monthly",
  annual: "ironlock_annual",
  lifetime: "ironlock_lifetime",
  // Top tier — unlocks the Smart Features (broker circuit breaker). Two
  // billing options, both grant the same "trader_pro" entitlement server-side.
  trader_pro: "ironlock_traderpro",
  trader_pro_monthly: "traderpro_monthly",
  // Short-duration one-time CONSUMABLE passes. Users can re-buy the same
  // SKU once the timer expires (the backend enforces expiry via
  // `current_period_end`; Play Billing enforces the "consume before you
  // can re-buy" invariant natively).
  day1: "ironlock_1d",
  day3: "ironlock_3d",
  day7: "ironlock_7d",
} as const;

export type TierKey = keyof typeof PRODUCT_IDS;

// One-time (non-subscription) SKUs — includes lifetime AND day passes.
// The day passes are additionally CONSUMABLE so they can be re-purchased
// after they expire.
const ONE_TIME_TIERS = new Set<TierKey>(["lifetime", "day1", "day3", "day7"]);
const CONSUMABLE_TIERS = new Set<TierKey>(["day1", "day3", "day7"]);

function isOneTime(tier: TierKey): boolean { return ONE_TIME_TIERS.has(tier); }
function isConsumable(tier: TierKey): boolean { return CONSUMABLE_TIERS.has(tier); }

// Utility used by callers who only have the productId (e.g. restore flow).
export function tierFromProductId(productId: string | undefined): TierKey | undefined {
  if (!productId) return undefined;
  for (const [tier, pid] of Object.entries(PRODUCT_IDS) as [TierKey, string][]) {
    if (pid === productId) return tier;
  }
  return undefined;
}

export type IAPAvailability =
  | { available: true }
  | { available: false; reason: string };

// Lazy-load expo-iap so the JS bundle doesn't crash in Expo Go.
async function loadIap() {
  try {
    const mod = await import("expo-iap");
    return mod;
  } catch (e: any) {
    return null;
  }
}

export async function checkIAPAvailable(): Promise<IAPAvailability> {
  if (Platform.OS !== "android") {
    return { available: false, reason: "Google Play Billing only works on Android." };
  }
  const iap = await loadIap();
  if (!iap) {
    return { available: false, reason: "expo-iap not loaded (Expo Go preview)." };
  }
  try {
    // expo-iap exposes initConnection / connectionStatusListener
    if (typeof (iap as any).initConnection === "function") {
      await (iap as any).initConnection();
    }
    return { available: true };
  } catch (e: any) {
    return { available: false, reason: e?.message || "IAP init failed." };
  }
}

export async function fetchProducts(productIds: string[]): Promise<any[]> {
  const iap = await loadIap();
  if (!iap) return [];
  try {
    if (typeof (iap as any).fetchProducts === "function") {
      return await (iap as any).fetchProducts({
        skus: productIds,
        type: "all",
      });
    }
    if (typeof (iap as any).getProducts === "function") {
      return await (iap as any).getProducts(productIds);
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Live-price entry pulled straight from Google Play for the current device.
 * `display` is the locale-formatted string (e.g. "₹999.00" or "$49.99")
 * — this is the source of truth we render on the paywall so what the user
 * sees matches the Play checkout sheet exactly.
 *
 * `trialDays` is parsed for subscriptions when Play returns an intro/free
 * pricing phase (billingPeriod ISO-8601 like "P30D" or "P1M").
 */
export type LivePrice = {
  productId: string;
  display: string;
  amountMicros?: number;
  currency?: string;
  trialDays?: number;
  isSubscription: boolean;
};

function parseIsoDurationToDays(iso?: string): number | undefined {
  if (!iso || typeof iso !== "string") return undefined;
  // Accepts P30D, P1M, P1Y, P1W. Anything else → undefined.
  const m = iso.match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/);
  if (!m) return undefined;
  const y = parseInt(m[1] || "0", 10);
  const mo = parseInt(m[2] || "0", 10);
  const w = parseInt(m[3] || "0", 10);
  const d = parseInt(m[4] || "0", 10);
  return y * 365 + mo * 30 + w * 7 + d;
}

function extractLivePrice(product: any): LivePrice | null {
  if (!product) return null;
  const productId: string | undefined = product.productId || product.id;
  if (!productId) return null;

  // ----- Subscription (Play Billing v5) -----
  // product.subscriptionOfferDetails: [{ basePlanId, offerId, pricingPhases: { pricingPhaseList: [...] } }]
  const offers = product.subscriptionOfferDetails || product.subscriptionOfferDetailsAndroid;
  if (Array.isArray(offers) && offers.length > 0) {
    // Prefer an offer that includes a free-trial phase (priceAmountMicros=0),
    // otherwise take the first offer (base plan).
    let chosen = offers[0];
    let trialDays: number | undefined = undefined;
    for (const off of offers) {
      const phases = off?.pricingPhases?.pricingPhaseList || off?.pricingPhases || [];
      if (!Array.isArray(phases)) continue;
      const freePhase = phases.find((p: any) => Number(p?.priceAmountMicros ?? p?.formattedPrice ?? -1) === 0);
      if (freePhase) {
        chosen = off;
        trialDays = parseIsoDurationToDays(freePhase.billingPeriod || freePhase.billingPeriodAndroid);
        break;
      }
    }
    const phases = chosen?.pricingPhases?.pricingPhaseList || chosen?.pricingPhases || [];
    const paidPhase = Array.isArray(phases)
      ? phases.find((p: any) => Number(p?.priceAmountMicros ?? -1) > 0)
      : undefined;
    const displayPhase = paidPhase || (Array.isArray(phases) ? phases[phases.length - 1] : undefined);
    const display: string | undefined = displayPhase?.formattedPrice;
    if (!display) return null;
    return {
      productId,
      display,
      amountMicros: Number(displayPhase?.priceAmountMicros) || undefined,
      currency: displayPhase?.priceCurrencyCode,
      trialDays,
      isSubscription: true,
    };
  }

  // ----- One-time in-app (lifetime) -----
  const oneTime = product.oneTimePurchaseOfferDetails || product.oneTimePurchaseOfferDetailsAndroid;
  if (oneTime) {
    return {
      productId,
      display: oneTime.formattedPrice,
      amountMicros: Number(oneTime.priceAmountMicros) || undefined,
      currency: oneTime.priceCurrencyCode,
      isSubscription: false,
    };
  }

  // ----- Fallback fields (older expo-iap shapes) -----
  const display: string | undefined =
    product.localizedPrice || product.price_string || product.formattedPrice || product.price;
  if (display) {
    return {
      productId,
      display,
      currency: product.currency || product.priceCurrencyCode,
      isSubscription: false,
    };
  }
  return null;
}

/**
 * Fetch the CURRENT Play Store prices for our three SKUs. Returns a map
 * keyed by product_id → LivePrice. Returns {} if IAP unavailable (preview,
 * iOS, sideload without Play, etc.), in which case callers should fall
 * back to the backend PRICING dict.
 */
export async function fetchLivePrices(): Promise<Record<string, LivePrice>> {
  const iap = await loadIap();
  if (!iap) return {};
  try {
    // Some expo-iap versions require connection init first.
    const conn = (iap as any).initConnection;
    if (typeof conn === "function") {
      try { await conn(); } catch {}
    }
  } catch {}
  const subsIds = [PRODUCT_IDS.monthly, PRODUCT_IDS.annual, PRODUCT_IDS.trader_pro, PRODUCT_IDS.trader_pro_monthly];
  const inappIds = [
    PRODUCT_IDS.lifetime,
    // Day passes are also `inapp` (one-time) products in Play Console —
    // just with the "Consumable" flag flipped on so users can re-buy.
    PRODUCT_IDS.day1,
    PRODUCT_IDS.day3,
    PRODUCT_IDS.day7,
  ];
  const collected: any[] = [];
  const iapAny = (await loadIap()) as any;
  // Try typed fetches first (v4 API).
  try {
    if (typeof iapAny.fetchProducts === "function") {
      const s = await iapAny.fetchProducts({ skus: subsIds, type: "subs" });
      if (Array.isArray(s)) collected.push(...s);
      const i = await iapAny.fetchProducts({ skus: inappIds, type: "inapp" });
      if (Array.isArray(i)) collected.push(...i);
    }
  } catch {}
  // Legacy fallback: unified getProducts / getSubscriptions.
  if (collected.length === 0) {
    try {
      if (typeof iapAny.getSubscriptions === "function") {
        const s = await iapAny.getSubscriptions(subsIds);
        if (Array.isArray(s)) collected.push(...s);
      }
      if (typeof iapAny.getProducts === "function") {
        const i = await iapAny.getProducts(inappIds);
        if (Array.isArray(i)) collected.push(...i);
      }
    } catch {}
  }

  const out: Record<string, LivePrice> = {};
  for (const p of collected) {
    const lp = extractLivePrice(p);
    if (lp) out[lp.productId] = lp;
  }
  return out;
}

export type PurchaseResult = {
  ok: boolean;
  productId?: string;
  purchaseToken?: string;
  isSubscription?: boolean;
  raw?: any;
  /** The exact string Google Play signed (INAPP_PURCHASE_DATA). */
  originalJson?: string;
  /** Base64 RSA-SHA1 signature Play returned. */
  signature?: string;
  error?: string;
  /** Raw error code from expo-iap (e.g. "E_USER_CANCELLED"), if any. */
  errorCode?: string;
};

export async function purchaseTier(tier: TierKey): Promise<PurchaseResult> {
  const iap = await loadIap();
  if (!iap) {
    return { ok: false, error: "Google Play Billing is unavailable in preview. Install the production build to purchase." };
  }
  const productId = PRODUCT_IDS[tier];
  const isSubscription = !isOneTime(tier);

  try {
    // expo-iap v4: requestPurchase({ request: { android: { skus: [...] } }, type })
    const fn = (iap as any).requestPurchase;
    if (typeof fn !== "function") {
      return { ok: false, error: "requestPurchase not available in this expo-iap version." };
    }
    const result = await fn({
      request: { android: { skus: [productId] } },
      type: isSubscription ? "subs" : "inapp",
    });
    // result might be void (event-driven) — we read the latest purchase via getAvailablePurchases.
    let purchase: any = result;
    if (!purchase || (Array.isArray(purchase) && purchase.length === 0)) {
      const getAvail = (iap as any).getAvailablePurchases;
      if (typeof getAvail === "function") {
        const all = await getAvail();
        purchase = Array.isArray(all)
          ? all.find((p: any) => p.productId === productId || p.productIds?.includes(productId))
          : undefined;
      }
    }
    if (Array.isArray(purchase)) purchase = purchase[0];
    if (!purchase) {
      return { ok: false, error: "Purchase completed but receipt was empty." };
    }

    const token: string | undefined =
      purchase.purchaseToken || purchase.purchase_token || purchase.transactionReceipt;
    if (!token) {
      return { ok: false, error: "Purchase receipt missing token." };
    }

    // Extract Google Play signature + original JSON for server-side local
    // signature verification. Field names vary slightly across expo-iap
    // versions and Android build tools, so we probe several fallbacks.
    const originalJson: string | undefined =
      purchase.dataAndroid ||
      purchase.originalJsonAndroid ||
      purchase.originalJson ||
      purchase.INAPP_PURCHASE_DATA;
    const signature: string | undefined =
      purchase.signatureAndroid ||
      purchase.signature ||
      purchase.INAPP_DATA_SIGNATURE;

    return {
      ok: true,
      productId,
      purchaseToken: token,
      isSubscription,
      raw: purchase,
      originalJson,
      signature,
    };
  } catch (e: any) {
    const code = e?.code || "";
    if (code.includes("CANCEL") || code === "E_USER_CANCELLED") {
      return { ok: false, error: "Purchase canceled.", errorCode: code || "E_USER_CANCELLED" };
    }
    return { ok: false, error: e?.message || "Purchase failed.", errorCode: code || null };
  }
}

export async function finishPurchase(raw: any, opts?: { productId?: string }): Promise<void> {
  const iap = await loadIap();
  if (!iap) return;
  try {
    // Day passes are CONSUMABLE — we must consume the token so the user
    // can buy the same SKU again after it expires. For subscriptions +
    // lifetime we ack as non-consumable (the standard non-consumable
    // in-app purchase / active subscription pattern).
    const productId = opts?.productId
      || raw?.productId
      || (Array.isArray(raw?.productIds) ? raw.productIds[0] : undefined);
    const tier = tierFromProductId(productId);
    const consumable = tier ? isConsumable(tier) : false;
    const fn = (iap as any).finishTransaction;
    if (typeof fn === "function") {
      const normalizedPurchase = {
        ...(raw && typeof raw === "object" ? raw : {}),
        purchaseToken: raw?.purchaseToken || raw?.purchase_token || raw?.transactionReceipt,
        productId,
      };
      await fn({ purchase: normalizedPurchase, isConsumable: consumable });
      return;
    }
    const ackFn = (iap as any).acknowledgePurchaseAndroid;
    const token = raw?.purchaseToken || raw?.purchase_token || raw?.transactionReceipt;
    if (!consumable && typeof ackFn === "function" && token) {
      await ackFn({ token });
    }
  } catch (e) {
    console.warn("[iap] finishPurchase failed:", e);
  }
}

// Query Google Play for all previously-owned purchases on this Google account.
// Returns them in the same shape as purchaseTier() so the caller can send each
// one through /premium/google-play-verify (which is idempotent).
export async function restorePurchases(): Promise<PurchaseResult[]> {
  const iap = await loadIap();
  if (!iap) {
    return [{ ok: false, error: "Google Play Billing is unavailable in preview." }];
  }
  try {
    // Initialize connection if not already done.
    const conn = (iap as any).initConnection || (iap as any).connect;
    if (typeof conn === "function") {
      try { await conn(); } catch {}
    }
    const getAvail =
      (iap as any).getAvailablePurchases ||
      (iap as any).getAvailableItems;
    if (typeof getAvail !== "function") {
      return [{ ok: false, error: "restore not supported by this build." }];
    }
    // Ask for BOTH subscription and one-time products. Some versions of
    // expo-iap require explicit type-args; probe both.
    const all: any[] = [];
    try {
      const subs = await getAvail({ type: "subs" });
      if (Array.isArray(subs)) all.push(...subs);
    } catch {}
    try {
      const inapp = await getAvail({ type: "inapp" });
      if (Array.isArray(inapp)) all.push(...inapp);
    } catch {}
    // Fallback: single call with no args returns everything.
    if (all.length === 0) {
      try {
        const any = await getAvail();
        if (Array.isArray(any)) all.push(...any);
      } catch {}
    }

    if (all.length === 0) {
      return [{ ok: false, error: "No prior purchases found for this Google account." }];
    }

    const KNOWN = new Set(Object.values(PRODUCT_IDS));
    const results: PurchaseResult[] = [];
    for (const p of all) {
      const productId: string | undefined =
        p.productId || (Array.isArray(p.productIds) ? p.productIds[0] : undefined);
      if (!productId || !KNOWN.has(productId)) continue;
      const token: string | undefined =
        p.purchaseToken || p.purchase_token || p.transactionReceipt;
      if (!token) continue;
      const originalJson: string | undefined =
        p.dataAndroid || p.originalJsonAndroid || p.originalJson || p.INAPP_PURCHASE_DATA;
      const signature: string | undefined =
        p.signatureAndroid || p.signature || p.INAPP_DATA_SIGNATURE;
      results.push({
        ok: true,
        productId,
        purchaseToken: token,
        isSubscription: !isOneTime(tierFromProductId(productId) as TierKey),
        raw: p,
        originalJson,
        signature,
      });
    }
    if (results.length === 0) {
      return [{ ok: false, error: "No matching IronLock purchases found." }];
    }
    return results;
  } catch (e: any) {
    return [{ ok: false, error: e?.message || "Restore failed." }];
  }
}
