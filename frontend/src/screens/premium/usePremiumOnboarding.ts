import { useCallback, useRef, useState } from "react";
import { Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import { getLocales } from "expo-localization";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { loadOnboarding, saveOnboarding } from "@/src/lib/onboarding-store";
import { fetchLivePrices, finishPurchase, PRODUCT_IDS, purchaseTier, type LivePrice } from "@/src/lib/iap";
import { rcEnabled, rcPrices, rcPurchaseTier } from "@/src/lib/revenuecat";
import { setupIntent, type Setup } from "@/src/lib/setup-model";
import { ensurePermission } from "@/src/lib/push";
import { syncTrialReminders } from "@/src/lib/trial-reminders";

export type PremiumStatus = Awaited<ReturnType<typeof api.premiumStatus>>;
export type PlanTier = "annual" | "monthly" | "trader_pro" | "trader_pro_monthly";
export type Plan = { tier: PlanTier; label?: string; price: string; amount: number; period: string; live: boolean; smart?: boolean };
export type PremiumOnboardingModel = ReturnType<typeof usePremiumOnboarding>;
export function formatTrialDate(value?: string | null) {
  const date = new Date(value || "");
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Confirming date…";
}

export function usePremiumOnboarding(setup: Setup, onDone: () => void) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<"annual" | "monthly">("annual");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [estimatedEnd, setEstimatedEnd] = useState("");
  const [ready, setReady] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reminder, setReminder] = useState("Notifications are optional. In-app reminders show before your trial ends.");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const ackSignIn = () => setNeedsSignIn(false);
  const running = useRef(false);
  const execute = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { running.current = false; setBusy(false); }
  };
  useFocusEffect(useCallback(() => {
    let alive = true;
    void (async () => {
      try {
        const id = await getOrCreateDeviceId(); await api.registerDevice(id);
        const currency = getLocales()[0]?.regionCode === "IN" ? "inr" : "usd";
        const [ob, st, prices, offer, live] = await Promise.all([loadOnboarding(), api.premiumStatus(id), api.pricing(currency), api.trialOffer(), NATIVE_AVAILABLE ? fetchLivePrices() : Promise.resolve({} as Record<string, LivePrice>)]);
        // iOS prices come from RevenueCat/App Store (StoreKit), not Google Play.
        const rc = Platform.OS === "ios" && rcEnabled ? await rcPrices() : {};
        if (!alive) return;
        setStatus(st); setEstimatedEnd(offer.estimated_end); setSelected(ob.premiumPlan || "annual");
        setPage(Math.max(1, Math.min(st.active ? 10 : 9, ob.premiumPage || 1)));
        setPlans([
          ...(["annual", "monthly"] as const).flatMap(tier => {
            const plan = prices.plans.find(p => p.tier === tier); if (!plan) return [];
            const local = live[PRODUCT_IDS[tier]];
            return [{ tier, price: rc[tier]?.display || local?.display || plan.amount_display, amount: rc[tier]?.amount ?? (local?.amountMicros ? local.amountMicros / 1000000 : plan.amount_minor / 100), period: tier === "annual" ? "year" : "month", live: !!(rc[tier] || local) }];
          }),
          // Trader Pro — Smart Features. Real paid subscriptions (no trial);
          // prices shown live from the store (Google Play / App Store) when available.
          ...(["trader_pro", "trader_pro_monthly"] as const).flatMap(tier => {
            const plan = prices.plans.find(p => p.tier === tier); if (!plan) return [];
            const local = live[PRODUCT_IDS[tier]];
            return [{ tier, label: plan.label, price: rc[tier]?.display || local?.display || plan.amount_display, amount: rc[tier]?.amount ?? (local?.amountMicros ? local.amountMicros / 1000000 : plan.amount_minor / 100), period: tier === "trader_pro" ? "year" : "month", live: !!(rc[tier] || local), smart: true }];
          }),
        ]);
      } catch { if (alive) setError("Couldn't load trial status and prices. Check your connection and retry."); }
      finally { if (alive) setReady(true); }
    })();
    return () => { alive = false; };
  }, [loadVersion]));
  const go = (next: number) => void execute(async () => { await saveOnboarding({ premiumPage: next }); setPage(next); });
  const select = (plan: "annual" | "monthly") => void execute(async () => { await saveOnboarding({ premiumPlan: plan }); setSelected(plan); });
  const skip = () => void execute(async () => { await saveOnboarding({ premiumChoice: status?.active ? status.is_trial ? "trial" : "paid" : "free", dismissedPaywall: true }); onDone(); });
  const enableReminders = () => void execute(async () => {
    const permission = await ensurePermission();
    if (permission !== "granted") { setReminder("Notifications are not enabled. In-app reminders remain available."); return; }
    const id = await getOrCreateDeviceId(); await api.pushSettingsUpdate(id, { trial_reminders: true });
    setReminder(status?.is_trial ? await syncTrialReminders() : "Notifications enabled. Reminders will be scheduled after your trial starts.");
  });
  // iOS: purchase via RevenueCat (StoreKit), then record the entitlement
  // server-side so Trader Pro's broker kill-switch stays server-enforced.
  const completeApplePurchase = async (id: string, tier: PlanTier) => {
    const res = await rcPurchaseTier(tier as RcTier);
    if (!res.ok) {
      if (res.code === "SIGN_IN_REQUIRED") { setNeedsSignIn(true); throw new Error("Sign in with Google to subscribe on iPhone."); }
      if (res.code === "USER_CANCELLED") throw new Error("Purchase canceled.");
      throw new Error(res.error);
    }
    await api.appleEntitlement({
      device_id: id, tier: res.tier, product_id: res.productId,
      is_trial: res.isTrial, expires_at: res.expiresAt ?? null, rc_app_user_id: res.rcUserId ?? null,
    });
    const fresh = await api.premiumStatus(id);
    if (!fresh.active) throw new Error("We couldn't confirm the purchase. If you were charged, use Restore in Settings.");
    setStatus(fresh);
    await saveOnboarding({ premiumChoice: res.isTrial ? "trial" : "paid", premiumPage: 10, dismissedPaywall: true });
    setPage(10);
  };
  // Verify + record a completed purchase, then jump to success.
  const completePurchase = async (id: string, tier: PlanTier) => {
    if (Platform.OS === "ios") { await completeApplePurchase(id, tier); return; }
    const result = await purchaseTier(tier);
    if (!result?.productId || !result?.purchaseToken) throw new Error("Purchase didn't complete. Please try again.");
    await api.googlePlayVerify({
      device_id: id, product_id: result.productId, purchase_token: result.purchaseToken,
      is_subscription: !!result.isSubscription, receipt_dump: result.raw,
      original_json: result.originalJson, signature: result.signature,
    });
    // Acknowledge/consume with Google Play immediately after backend verification
    // so Play does not auto-cancel the subscription after 3 minutes (test) / 3 days (prod).
    await finishPurchase(
      result.raw || { purchaseToken: result.purchaseToken, productId: result.productId },
      { productId: result.productId },
    );
    const fresh = await api.premiumStatus(id);
    if (!fresh.active) throw new Error("We couldn't confirm the purchase. If you were charged, use Restore in Settings.");
    setStatus(fresh);
    await saveOnboarding({ premiumChoice: "paid", premiumPage: 10, dismissedPaywall: true });
    setPage(10);
  };
  // Premium Annual/Monthly: start the 7-day free trial first. If a trial
  // can't be granted (already active, lapsed/paid subscriber, or reinstall
  // fingerprint block), fall back to purchasing the selected plan so the
  // user is never stuck with no way to buy.
  const activate = () => void execute(async () => {
    const id = await getOrCreateDeviceId(); await api.registerDevice(id);
    let fresh = await api.premiumStatus(id);
    if (fresh.active) {
      setStatus(fresh);
      await saveOnboarding({ premiumChoice: fresh.is_trial ? "trial" : "paid", premiumPage: 10, premiumPlan: selected, dismissedPaywall: true });
      setPage(10);
      return;
    }
    // iOS: the 7-day free trial is Apple's introductory offer on the Premium
    // package, so "start trial" == purchase the selected Premium plan (the
    // App Store shows "7 days free, then …"). No fingerprint trial on iOS.
    if (Platform.OS === "ios") { await completeApplePurchase(id, selected); return; }
    if (!NATIVE_AVAILABLE) throw new Error("Open the installed IronLock Android app to start your trial or subscribe. Nothing was charged here. You can continue free.");
    const fp = await native.getInstallFingerprint();
    if (!fp) throw new Error("Could not verify this installation. Please retry in the Android app.");
    if (fresh.trial_available !== false) {
      try { await api.trialStart(id, setupIntent(setup), fp, "onboarding_7d"); } catch { /* fall through to purchase */ }
      fresh = await api.premiumStatus(id);
      setStatus(fresh);
    }
    if (fresh.active) {
      await saveOnboarding({ premiumChoice: fresh.is_trial ? "trial" : "paid", premiumPage: 10, premiumPlan: selected, dismissedPaywall: true });
      setReminder(await syncTrialReminders().catch(() => "Reminders couldn't be scheduled. Enable them in Settings; in-app reminders remain available."));
      setPage(10);
      return;
    }
    // Trial unavailable → buy the selected Premium plan instead.
    await completePurchase(id, selected);
  });
  const retry = () => { setError(""); setReady(false); setLoadVersion(v => v + 1); };
  // Trader Pro is a real paid subscription (no trial) — purchase + verify.
  const buy = (tier: PlanTier) => void execute(async () => {
    const id = await getOrCreateDeviceId(); await api.registerDevice(id);
    await completePurchase(id, tier);
  });
  return { page, selected, plans, status, estimatedEnd, ready, busy, error, reminder, needsSignIn, ackSignIn, go, select, skip, activate, enableReminders, retry, buy };
}