// Shared day-pass purchase pipeline. Reused by:
//   * app/paywall.tsx (the row-tap flow on the "TRY A DAY PASS" section)
//   * app/(tabs)/index.tsx (the "EXTEND" button on the Vault countdown chip)
//
// Both surfaces call `buyDayPass(tier)`; success bumps the entitlement
// and callers just refresh their local premium state.
import { purchaseTier, finishPurchase, type TierKey } from "@/src/lib/iap";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { analytics } from "@/src/lib/analytics";
import { mixpanel } from "@/src/lib/mixpanel";

export type DayPassTier = "day1" | "day3" | "day7";

export interface DayPassResult {
  ok: boolean;
  tier: DayPassTier;
  error?: string;
  errorCode?: string;
  verified?: boolean;
}

// Single tap → Play sheet → verify → consume. On success the backend
// extends `current_period_end` additively (see server.py `day_pass_duration`
// branch), so this can safely be called multiple times to stack days.
export async function buyDayPass(tier: DayPassTier, source: "paywall" | "vault_countdown"): Promise<DayPassResult> {
  const t: TierKey = tier;
  analytics.logEvent("day_pass_buy_started", { tier, source });
  try {
    const deviceId = await getOrCreateDeviceId();
    const result = await purchaseTier(t);
    if (!result.ok) {
      analytics.logEvent("day_pass_buy_failed", {
        tier, source,
        reason: (result.error || "unknown").slice(0, 80),
        error_code: result.errorCode || null,
      });
      mixpanel.track("day_pass_buy_failed", { tier, source, reason: result.error, error_code: result.errorCode || null });
      return { ok: false, tier, error: result.error, errorCode: result.errorCode };
    }
    const verify = await api.googlePlayVerify({
      device_id: deviceId,
      product_id: result.productId!,
      purchase_token: result.purchaseToken!,
      is_subscription: false,   // day passes are ALWAYS one-time.
      receipt_dump: result.raw,
      original_json: result.originalJson,
      signature: result.signature,
    });
    // Consumes the token (day passes are CONSUMABLE) so the user can
    // buy the same SKU again after it expires. finishPurchase reads the
    // productId to make the consume-vs-acknowledge decision.
    await finishPurchase(result.raw, { productId: result.productId });

    analytics.logEvent("day_pass_buy_completed", {
      tier, source, verified: !!verify.verified,
    });
    mixpanel.track("day_pass_buy_completed", { tier, source, verified: !!verify.verified });
    try { mixpanel.flush(); } catch { /* noop */ }
    mixpanel.peopleSet({ premium_tier: verify.tier || tier, premium_verified: !!verify.verified });
    return { ok: true, tier, verified: !!verify.verified };
  } catch (e: any) {
    const msg = e?.message || "Could not complete purchase.";
    analytics.logEvent("day_pass_buy_error", { tier, source, reason: msg.slice(0, 80) });
    return { ok: false, tier, error: msg };
  }
}
