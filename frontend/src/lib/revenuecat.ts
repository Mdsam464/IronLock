// RevenueCat wrapper for iOS in-app subscriptions (StoreKit).
//
// Android keeps its existing Google Play Billing flow (see iap.ts); this
// module is used ONLY on iOS (and the web/dev preview against RevenueCat's
// Test Store so the flow can be exercised without a device).
//
// Design mirrors iap.ts: everything is lazy-loaded and fails soft so the JS
// bundle never crashes in Expo Go (where the native module is absent).
//
// Tier vocabulary matches the rest of the app / backend:
//   "monthly" | "annual"            → Premium (grants "premium")
//   "trader_pro_monthly" | "trader_pro" → Trader Pro (grants "trader_pro")
import { Platform } from "react-native";

import { getSession } from "@/src/lib/auth";

export const RC_ENTITLEMENT = "pro"; // single entitlement; tier derived from product

// RevenueCat drives iOS. On web/dev preview we point at the Test Store so the
// purchase flow is exercisable. Android is intentionally excluded (keeps the
// existing Google Play system untouched).
export const rcEnabled = Platform.OS === "ios" || (Platform.OS === "web" && __DEV__);

export type RcTier = "monthly" | "annual" | "trader_pro" | "trader_pro_monthly";

// RevenueCat package identifier → our tier.
const PACKAGE_TIER: Record<string, RcTier> = {
  $rc_monthly: "monthly",
  $rc_annual: "annual",
  trader_pro_monthly: "trader_pro_monthly",
  trader_pro_annual: "trader_pro",
};

function keyFor(): string | null {
  const TEST = process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY;
  const IOS = process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY;
  if (Platform.OS === "web" || __DEV__) return TEST || null; // Expo Go + web preview → Test Store
  if (Platform.OS === "ios") return IOS || null;
  return TEST || null;
}

let _mod: any = null;
let _configured = false;
let _loggedInAs: string | null = null;

async function loadRc(): Promise<any | null> {
  if (_mod) return _mod;
  try {
    _mod = await import("react-native-purchases");
    return _mod;
  } catch {
    return null;
  }
}

function Purchases(mod: any): any {
  return mod?.default ?? mod;
}

/** Signals the caller should route to sign-in before purchasing. */
export class SignInRequiredError extends Error {
  code = "SIGN_IN_REQUIRED";
  constructor() {
    super("Sign in to subscribe on iPhone.");
  }
}

/** Configure + bind the signed-in identity. Throws SignInRequiredError when
 *  there is no session (iOS purchases require a signed-in account). */
async function ensureReady(): Promise<{ P: any; userId: string }> {
  if (!rcEnabled) throw new Error("Apple purchases are only available on iOS.");
  const mod = await loadRc();
  if (!mod) throw new Error("Install the IronLock iOS build to subscribe. In-app purchases aren't available in this preview.");
  const P = Purchases(mod);
  const key = keyFor();
  if (!key) throw new Error("Subscriptions are temporarily unavailable. Please try again later.");

  if (!_configured) {
    try {
      const LOG_LEVEL = mod.LOG_LEVEL;
      if (LOG_LEVEL && typeof P.setLogLevel === "function") {
        P.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN);
      }
      P.configure({ apiKey: key });
      _configured = true;
    } catch (e: any) {
      throw new Error(e?.message || "Could not start the purchase service.");
    }
  }

  const session = await getSession();
  if (!session?.user?.id) throw new SignInRequiredError();
  const userId = session.user.id;
  if (_loggedInAs !== userId) {
    await P.logIn(userId);
    _loggedInAs = userId;
  }
  return { P, userId };
}

export type RcEntitlement = {
  active: boolean;
  tier?: RcTier;
  grants?: "premium" | "trader_pro";
  productId?: string;
  isTrial: boolean;
  expiresAt?: string | null;
  rcUserId?: string | null;
};

function grantsFor(tier?: RcTier): "premium" | "trader_pro" | undefined {
  if (!tier) return undefined;
  return tier === "trader_pro" || tier === "trader_pro_monthly" ? "trader_pro" : "premium";
}

// Build storeProductId → tier from the current offerings, so we can label the
// active entitlement without hardcoding store product ids.
async function productTierMap(P: any): Promise<Record<string, RcTier>> {
  const map: Record<string, RcTier> = {};
  try {
    const offerings = await P.getOfferings();
    const pkgs = offerings?.current?.availablePackages ?? [];
    for (const pkg of pkgs) {
      const tier = PACKAGE_TIER[pkg.identifier];
      const pid = pkg?.product?.identifier;
      if (tier && pid) map[pid] = tier;
    }
  } catch { /* ignore */ }
  return map;
}

function deriveFromCustomerInfo(info: any, pidMap: Record<string, RcTier>): RcEntitlement {
  const ent = info?.entitlements?.active?.[RC_ENTITLEMENT];
  if (!ent) return { active: false, isTrial: false, rcUserId: info?.originalAppUserId ?? null };
  const productId: string | undefined = ent.productIdentifier;
  const tier = productId ? pidMap[productId] : undefined;
  return {
    active: true,
    tier,
    grants: grantsFor(tier),
    productId,
    isTrial: ent.periodType === "TRIAL" || ent.periodType === "INTRO",
    expiresAt: ent.expirationDate ?? null,
    rcUserId: info?.originalAppUserId ?? null,
  };
}

/** Localized price strings per tier for the iOS paywall (e.g. "₹999.00"). */
export async function rcPrices(): Promise<Partial<Record<RcTier, { display: string; isTrial: boolean; amount?: number }>>> {
  const out: Partial<Record<RcTier, { display: string; isTrial: boolean; amount?: number }>> = {};
  if (!rcEnabled) return out;
  try {
    const mod = await loadRc();
    if (!mod) return out;
    const P = Purchases(mod);
    const key = keyFor();
    if (key && !_configured) { try { P.configure({ apiKey: key }); _configured = true; } catch { /* noop */ } }
    const offerings = await P.getOfferings();
    const pkgs = offerings?.current?.availablePackages ?? [];
    for (const pkg of pkgs) {
      const tier = PACKAGE_TIER[pkg.identifier];
      if (!tier) continue;
      const display = pkg?.product?.priceString;
      const amount = Number(pkg?.product?.price) || undefined;
      const hasTrial = !!(pkg?.product?.introPrice && Number(pkg.product.introPrice.price) === 0);
      if (display) out[tier] = { display, isTrial: hasTrial, amount };
    }
  } catch { /* ignore */ }
  return out;
}

export type RcPurchaseResult =
  | { ok: true; tier: RcTier; grants: "premium" | "trader_pro"; productId?: string; isTrial: boolean; expiresAt?: string | null; rcUserId?: string | null }
  | { ok: false; error: string; code?: string };

/** Purchase the package for a tier. Requires sign-in (throws SignInRequiredError). */
export async function rcPurchaseTier(tier: RcTier): Promise<RcPurchaseResult> {
  let P: any;
  try {
    ({ P } = await ensureReady());
  } catch (e: any) {
    if (e instanceof SignInRequiredError) return { ok: false, error: e.message, code: "SIGN_IN_REQUIRED" };
    return { ok: false, error: e?.message || "Purchase unavailable." };
  }
  try {
    const offerings = await P.getOfferings();
    const pkgs = offerings?.current?.availablePackages ?? [];
    const pkg = pkgs.find((p: any) => PACKAGE_TIER[p.identifier] === tier);
    if (!pkg) return { ok: false, error: "This plan isn't available right now." };

    const res = await P.purchasePackage(pkg);
    const info = res?.customerInfo ?? res;
    const pidMap = await productTierMap(P);
    const ent = deriveFromCustomerInfo(info, pidMap);
    if (!ent.active) return { ok: false, error: "Purchase didn't complete. Please try again." };
    const grants = ent.grants ?? grantsFor(tier)!;
    return {
      ok: true,
      tier,
      grants,
      productId: ent.productId ?? pkg?.product?.identifier,
      isTrial: ent.isTrial,
      expiresAt: ent.expiresAt,
      rcUserId: ent.rcUserId,
    };
  } catch (e: any) {
    const code = e?.code || e?.userCancelled ? "USER_CANCELLED" : (e?.code || "");
    if (e?.userCancelled || String(code).includes("CANCEL")) {
      return { ok: false, error: "Purchase canceled.", code: "USER_CANCELLED" };
    }
    return { ok: false, error: e?.message || "Purchase failed.", code };
  }
}

/** Restore prior purchases and return the active entitlement (if any). */
export async function rcRestore(): Promise<RcEntitlement | { error: string; code?: string }> {
  let P: any;
  try {
    ({ P } = await ensureReady());
  } catch (e: any) {
    if (e instanceof SignInRequiredError) return { error: e.message, code: "SIGN_IN_REQUIRED" };
    return { error: e?.message || "Restore unavailable." };
  }
  try {
    const info = await P.restorePurchases();
    const pidMap = await productTierMap(P);
    return deriveFromCustomerInfo(info, pidMap);
  } catch (e: any) {
    return { error: e?.message || "Restore failed." };
  }
}

/** Current active entitlement without triggering a purchase/restore. */
export async function rcActiveEntitlement(): Promise<RcEntitlement | null> {
  if (!rcEnabled) return null;
  try {
    const { P } = await ensureReady();
    const info = await P.getCustomerInfo();
    const pidMap = await productTierMap(P);
    return deriveFromCustomerInfo(info, pidMap);
  } catch {
    return null;
  }
}

/** Clear the RevenueCat identity on sign-out. */
export async function rcLogout(): Promise<void> {
  if (!rcEnabled || !_configured) return;
  try {
    const mod = await loadRc();
    if (!mod) return;
    await Purchases(mod).logOut();
    _loggedInAs = null;
  } catch { /* noop */ }
}
