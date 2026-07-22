// Google Play Billing wrapper around expo-iap.
// Gracefully degrades in Expo Go preview (no native IAP module available).
import { Platform } from "react-native";

export const PRODUCT_IDS = {
  monthly: "ironlock_monthly",
  annual: "ironlock_annual",
  lifetime: "ironlock_lifetime",
} as const;

export type TierKey = keyof typeof PRODUCT_IDS;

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
};

export async function purchaseTier(tier: TierKey): Promise<PurchaseResult> {
  const iap = await loadIap();
  if (!iap) {
    return { ok: false, error: "Google Play Billing is unavailable in preview. Install the production build to purchase." };
  }
  const productId = PRODUCT_IDS[tier];
  const isSubscription = tier !== "lifetime";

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
      return { ok: false, error: "Purchase canceled." };
    }
    return { ok: false, error: e?.message || "Purchase failed." };
  }
}

export async function finishPurchase(raw: any): Promise<void> {
  const iap = await loadIap();
  if (!iap) return;
  try {
    const fn = (iap as any).finishTransaction || (iap as any).acknowledgePurchaseAndroid;
    if (typeof fn === "function") {
      await fn({ purchase: raw, isConsumable: false });
    }
  } catch {}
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
        isSubscription: productId !== PRODUCT_IDS.lifetime,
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
