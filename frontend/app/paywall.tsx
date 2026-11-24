// Paywall — the app's upsell / purchase screen. Shown after onboarding,
// on cold start when premium isn't active, and from in-app upgrade entry
// points (Settings, locked features, broker circuit, etc.).
//
// The visual layer is the SAME plan picker used on page 6/10 of the Premium
// onboarding (ChoosePlanPremium), so the experience is consistent everywhere.
//
// Plan behaviour (per product owner):
//   * Premium Annual / Monthly  → start the 7-day free trial first. If the
//     trial was already used on this install, the CTA buys the plan instead.
//   * Trader Pro (annual/monthly) → real Google Play purchase, no trial
//     (handled inside ChoosePlanPremium's smart-plan cards).
//   * Subscriptions only — no Lifetime, no Day Pass.
//   * "Restore Purchases" is kept (Google Play policy).
//   * Android back / close opens the freemium-exit dialog.

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { api } from "@/src/lib/api";
import { analytics } from "@/src/lib/analytics";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { saveOnboarding } from "@/src/lib/onboarding-store";
import { trackTrialLifecycle } from "@/src/lib/trial-analytics";
import { finishPurchase, restorePurchases } from "@/src/lib/iap";
import { rcRestore } from "@/src/lib/revenuecat";
import { defaultSetup } from "@/src/lib/setup-model";
import { useInterstitialAd } from "@/src/ads/useInterstitialAd";
import { ChoosePlanPremium } from "@/src/screens/premium/PremiumPlans";
import { P } from "@/src/screens/premium/premium-ui";
import { formatTrialDate, usePremiumOnboarding } from "@/src/screens/premium/usePremiumOnboarding";

export default function PaywallScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ context?: string; plan?: string }>();
  const destination = params.context === "onboarding" ? "/onboarding-intro" : "/(tabs)";
  const [setup] = useState(() => defaultSetup());
  const m = usePremiumOnboarding(setup, () => router.replace(destination as any));
  const interstitial = useInterstitialAd();
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);
  const acted = useRef(false);
  const redirected = useRef(false);

  useEffect(() => {
    analytics.logEvent("paywall_shown");
    interstitial.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Success / self-heal → leave the paywall. Paid users (and completed
  // purchases) redirect immediately; a trial only redirects after the user
  // actually started it here (so existing trial users can still upgrade).
  useEffect(() => {
    if (!m.ready || redirected.current) return;
    const st = m.status;
    if (st?.active && (acted.current || st.tier === "trader_pro")) {
      redirected.current = true;
      analytics.logEvent(acted.current ? "paywall_purchase_verified" : "paywall_auto_bypassed_active_premium");
      void (async () => { try { await trackTrialLifecycle(st); } catch { /* noop */ } router.replace(destination as any); })();
    }
  }, [m.ready, m.status, router, destination]);

  // iOS: a purchase attempt with no signed-in account asks the hook to route
  // to sign-in (RevenueCat needs a stable account to tie the subscription to).
  useEffect(() => {
    if (m.needsSignIn) { m.ackSignIn(); router.push("/signin-method" as any); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.needsSignIn]);

  const premiumCTA = () => { acted.current = true; m.activate(); };

  // Freemium exit — route into the free Soft Lock experience.
  const doContinueFree = useCallback(() => {
    analytics.logEvent("paywall_dismissed_to_free");
    void saveOnboarding({ dismissedPaywall: true });
    void (async () => { try { const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default; await AsyncStorage.setItem("ironlock.trial_paywall_acknowledged", "1"); } catch { /* non-fatal */ } })();
    void (async () => { try { await interstitial.show("paywall_dismiss"); } catch { /* ad failure never blocks routing */ } router.replace(destination as any); })();
  }, [router, interstitial, destination]);
  const confirmDismiss = useCallback(() => {
    analytics.logEvent("paywall_dismiss_prompted");
    const title = "Continue with free version?";
    const body = "The free version includes Soft Lock (up to 1 hour per session) with rewarded ads. It does NOT include the Trader Pro trading features — no broker connection, circuit breaker, or kill switch. Premium unlocks unlimited Hard Lock, anti-uninstall, and removes all ads; Trader Pro adds the broker circuit breaker.";
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(`${title}\n\n${body}`)) doContinueFree();
      else analytics.logEvent("paywall_dismissed_stay");
      return;
    }
    Alert.alert(title, body, [
      { text: "See plans", style: "cancel", onPress: () => analytics.logEvent("paywall_dismissed_stay") },
      { text: "Continue free", onPress: doContinueFree },
    ], { cancelable: true });
  }, [doContinueFree]);

  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      // iOS has no free tier: block back until the user starts the trial /
      // subscribes (or is already active). Android keeps the freemium exit.
      if (Platform.OS === "ios" && !m.status?.active) { analytics.logEvent("paywall_back_blocked_ios"); return true; }
      analytics.logEvent("paywall_back_pressed"); confirmDismiss(); return true;
    });
    return () => sub.remove();
  }, [confirmDismiss, m.status?.active]));

  const restore = async () => {
    if (busy) return;
    // iOS restore flows through RevenueCat (StoreKit), then records the
    // entitlement server-side (same path as an iOS purchase).
    if (Platform.OS === "ios") {
      setBusy(true); setBusyLabel("Restoring…"); setRestoreMsg(null);
      analytics.logEvent("paywall_restore_started");
      try {
        const deviceId = await getOrCreateDeviceId();
        const ent = await rcRestore();
        if ("error" in ent) {
          if (ent.code === "SIGN_IN_REQUIRED") { router.push("/signin-method" as any); return; }
          analytics.logEvent("paywall_restore_none");
          setRestoreMsg(ent.error); return;
        }
        if (ent.active && ent.tier) {
          await api.appleEntitlement({ device_id: deviceId, tier: ent.tier, product_id: ent.productId, is_trial: ent.isTrial, expires_at: ent.expiresAt ?? null, rc_app_user_id: ent.rcUserId ?? null });
          analytics.logEvent("paywall_restore_success");
          try { const fresh = await api.premiumStatus(deviceId); void trackTrialLifecycle(fresh); } catch { /* noop */ }
          redirected.current = true;
          router.replace(destination as any);
        } else {
          analytics.logEvent("paywall_restore_none");
          setRestoreMsg("We couldn't find an active IronLock subscription on your Apple account.");
        }
      } catch (e: any) {
        analytics.logEvent("paywall_restore_error");
        setRestoreMsg(e?.message || "Restore failed. Please try again.");
      } finally { setBusy(false); setBusyLabel(""); }
      return;
    }
    setBusy(true); setBusyLabel("Restoring…"); setRestoreMsg(null);
    analytics.logEvent("paywall_restore_started");
    try {
      const deviceId = await getOrCreateDeviceId();
      const results = await restorePurchases();
      let restoredOne = false;
      for (const r of results) {
        if (!r.ok || !r.productId || !r.purchaseToken) continue;
        try {
          const v = await api.googlePlayVerify({ device_id: deviceId, product_id: r.productId, purchase_token: r.purchaseToken, is_subscription: !!r.isSubscription, receipt_dump: r.raw, original_json: r.originalJson, signature: r.signature });
          if (v.verified || v.signature_verified) { restoredOne = true; try { await finishPurchase(r.raw, { productId: r.productId }); } catch { /* noop */ } }
        } catch { /* try next */ }
      }
      if (restoredOne) {
        analytics.logEvent("paywall_restore_success");
        try { const fresh = await api.premiumStatus(deviceId); void trackTrialLifecycle(fresh); } catch { /* noop */ }
        redirected.current = true;
        Alert.alert("Purchase Restored", "Your IronLock premium is now active on this device.", [{ text: "Let's go", onPress: () => router.replace(destination as any) }]);
      } else {
        analytics.logEvent("paywall_restore_none");
        const firstErr = results.find((r) => !r.ok)?.error;
        setRestoreMsg(firstErr || "We couldn't find an active IronLock purchase on this Google account.");
      }
    } catch (e: any) {
      analytics.logEvent("paywall_restore_error");
      setRestoreMsg(e?.message || "Restore failed. Please try again.");
    } finally { setBusy(false); setBusyLabel(""); }
  };

  const trialAvail = m.status?.trial_available !== false;
  const ctaLabel = m.status?.active ? "Continue" : trialAvail ? "Start 7-day Free Trial" : "Get Premium";
  const working = m.busy || busy;

  // Clear, never-stale price summary built from live plan prices (RevenueCat
  // on iOS, store price on Android, backend fallback otherwise).
  const monthlyPlan = m.plans.find((p) => p.tier === "monthly");
  const annualPlan = m.plans.find((p) => p.tier === "annual");
  const trialPriceLine =
    monthlyPlan && annualPlan
      ? (trialAvail
          ? `7-day free trial, then ${monthlyPlan.price}/mo or ${annualPlan.price}/yr`
          : `${monthlyPlan.price}/mo or ${annualPlan.price}/yr`)
      : null;

  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false, animation: "fade" }} />
      <StatusBar barStyle="dark-content" backgroundColor="#F3F9FF" />
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Text style={styles.headerStage}>PREMIUM</Text>
          {!(Platform.OS === "ios" && !m.status?.active) && (
            <Pressable onPress={confirmDismiss} hitSlop={20} style={styles.close} accessibilityLabel="Close paywall" accessibilityRole="button" testID="paywall-close-button">
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          )}
        </View>

        {!m.ready ? (
          <ActivityIndicator color={P.blue} style={{ marginTop: 60 }} testID="paywall-loading" />
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
            <Text style={styles.title} testID="paywall-title">Unlock IronLock Premium</Text>
            <Text style={styles.subtitle}>{trialAvail ? "Discipline that can't be bypassed. Pick your plan — start free." : "Discipline that can't be bypassed. Pick your plan to unlock Premium."}</Text>

            {trialPriceLine && !m.status?.active && (
              <View style={styles.trialPriceWrap}>
                <Text style={styles.trialPriceText} testID="paywall-trial-price">{trialPriceLine}</Text>
              </View>
            )}

            <ChoosePlanPremium model={m} />

            {trialAvail && !m.status?.active && (
              <Text style={styles.trialNote} testID="paywall-trial-note">{`If started now, your free trial ends ${formatTrialDate(m.estimatedEnd)}. No card, no auto-renew.`}</Text>
            )}

            {!!m.error && <View style={styles.msgWrap}><Text style={styles.error} testID="paywall-error">{m.error}</Text><Pressable onPress={m.retry} disabled={working}><Text style={styles.link}>Retry status and prices</Text></Pressable></View>}
            {!!restoreMsg && <Text style={styles.notice} testID="paywall-restore-msg">{restoreMsg}</Text>}

            <View style={styles.bottomArea}>
              <Pressable style={[styles.mainCTA, working && styles.ctaDisabled]} onPress={premiumCTA} disabled={working} testID="paywall-buy-button">
                {working ? <><ActivityIndicator color="#FFFFFF" /><Text style={styles.mainCTAText}>{busyLabel || "Working…"}</Text></> : <><Text style={styles.mainCTAText}>{ctaLabel}</Text><Text style={styles.ctaArrow}>→</Text></>}
              </Pressable>

              <Pressable onPress={restore} disabled={working} style={styles.linkBtn} testID="paywall-restore-button"><Text style={styles.restoreText}>Restore Purchases</Text></Pressable>
              {Platform.OS !== "ios" && (
                <Pressable onPress={confirmDismiss} disabled={working} style={styles.linkBtn} testID="paywall-continue-free-button"><Text style={styles.freeText}>Continue with free version (Soft Lock + ads · no trading features)</Text></Pressable>
              )}

              <Text style={styles.legal}>Cancel anytime in {Platform.OS === "ios" ? "the App Store" : "Google Play"}. By continuing you accept our <Text style={styles.link} onPress={() => router.push("/terms-of-service")}>Terms</Text> & <Text style={styles.link} onPress={() => router.push("/privacy-policy")}>Privacy Policy</Text>.</Text>
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F3F9FF" },
  header: { height: 56, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18 },
  headerStage: { fontSize: 11, fontWeight: "700", letterSpacing: 1.4, color: P.secondary },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: P.white, borderWidth: 1, borderColor: P.border, alignItems: "center", justifyContent: "center" },
  closeText: { fontSize: 32, lineHeight: 34, fontWeight: "300", color: P.ink, marginTop: -3 },
  scroll: { paddingHorizontal: 20, paddingBottom: 36 },
  title: { fontSize: 27, lineHeight: 32, fontWeight: "800", color: P.ink, letterSpacing: -0.6, marginTop: 4 },
  subtitle: { fontSize: 15, lineHeight: 22, color: P.secondary, marginTop: 8, marginBottom: 16 },
  trialPriceWrap: { alignSelf: "flex-start", backgroundColor: "#DFF0FF", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 20 },
  trialPriceText: { fontSize: 13, lineHeight: 18, fontWeight: "700", color: P.blue },
  trialNote: { fontSize: 12, lineHeight: 18, color: P.secondary, textAlign: "center", marginTop: 16, paddingHorizontal: 8 },
  msgWrap: { marginTop: 16, alignItems: "center", gap: 6 },
  error: { color: "#E94B4B", textAlign: "center", fontSize: 13 },
  notice: { color: P.secondary, textAlign: "center", marginTop: 12, fontSize: 13 },
  bottomArea: { marginTop: 22, paddingTop: 20, borderTopWidth: 1, borderTopColor: P.border },
  mainCTA: { height: 60, borderRadius: 32, backgroundColor: P.blue, alignItems: "center", justifyContent: "center", flexDirection: "row", paddingHorizontal: 20, gap: 10 },
  ctaDisabled: { opacity: 0.7 },
  mainCTAText: { color: "#FFFFFF", fontSize: 16, fontWeight: "800", letterSpacing: 0.6 },
  ctaArrow: { color: "#FFFFFF", fontSize: 22, fontWeight: "500" },
  restoreText: { textAlign: "center", color: P.ink, fontSize: 16, textDecorationLine: "underline" },
  freeText: { textAlign: "center", color: P.secondary, fontSize: 14, textDecorationLine: "underline" },
  linkBtn: { minHeight: 44, justifyContent: "center", alignItems: "center", marginTop: 14 },
  legal: { textAlign: "center", color: P.secondary, fontSize: 12, lineHeight: 19, marginTop: 22, paddingHorizontal: 10 },
  link: { color: P.blue, textDecorationLine: "underline" },
});
