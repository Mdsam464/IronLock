// Hard paywall — users cannot reach the main app without a valid subscription
// or lifetime purchase. Shown:
//   1. After onboarding completes (permissions.tsx routes here).
//   2. On every cold start when premium is not active (index.tsx routes here).
//
// UX contract:
//   * No back-navigation to /(tabs). Android back closes the app (default).
//   * Three tiers: Monthly, Annual (with 1-month free trial), Lifetime.
//   * Annual is the recommended default (biggest LTV + trial anchor).
//   * "RESTORE PURCHASES" is required by Google Play policy so users who
//     bought on another device can reactivate here.
//   * Screen is Stack-hosted with gesture disabled + hidden header so
//     users can't swipe/back-nav out.

import { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
  BackHandler,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, Stack, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Localization from "expo-localization";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { analytics } from "@/src/lib/analytics";
import { mixpanel } from "@/src/lib/mixpanel";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { saveOnboarding } from "@/src/lib/onboarding-store";
import { trackTrialLifecycle } from "@/src/lib/trial-analytics";
import {
  checkIAPAvailable,
  purchaseTier,
  restorePurchases,
  finishPurchase,
  fetchLivePrices,
  type LivePrice,
  type TierKey,
} from "@/src/lib/iap";
import { useInterstitialAd } from "@/src/ads/useInterstitialAd";

type Plan = {
  tier: TierKey;
  label: string;
  amount_minor: number;
  amount_display: string;
  billing: string;
  trial_days?: number;
  trial_copy?: string;
  badge?: string;
};

const TIER_ORDER: TierKey[] = ["annual", "monthly", "lifetime"];

// Auto-detect the user's currency from device locale/region. Indian users
// see INR, everyone else sees USD. This is a display-only default — the
// actual charge amount always comes from Play Store's live localized price
// (see fetchLivePrices in iap.ts).
function detectCurrency(): "inr" | "usd" {
  try {
    const locales = Localization.getLocales?.() ?? [];
    const regionCode: string | undefined =
      locales[0]?.regionCode ||
      (Localization as any).region ||
      undefined;
    const currencyCode: string | undefined =
      locales[0]?.currencyCode ||
      (Localization as any).currency ||
      undefined;
    if (
      (regionCode && regionCode.toUpperCase() === "IN") ||
      (currencyCode && currencyCode.toUpperCase() === "INR")
    ) {
      return "inr";
    }
  } catch { /* fall through to default */ }
  return "usd";
}

// Play Store product IDs must match the backend PRICING dict / iap.ts.
// Duplicated here (small) so we can look up live prices per tier without an
// extra import cycle.
const TIER_TO_PRODUCT_ID: Record<TierKey, string> = {
  monthly: "ironlock_monthly",
  annual: "ironlock_annual",
  lifetime: "ironlock_lifetime",
  day1: "ironlock_1d",
  day3: "ironlock_3d",
  day7: "ironlock_7d",
};

// Day-pass tiers rendered as a low-friction section above the main plan
// cards. Each is a Google Play CONSUMABLE one-time product so users can
// re-buy after the timer runs out.
const DAY_PASS_TIER_ORDER = ["day1", "day3", "day7"] as const;
type DayPassTier = (typeof DAY_PASS_TIER_ORDER)[number];

type DayPass = {
  tier: DayPassTier;
  label: string;
  duration_days: number;
  amount_minor: number;
  amount_display: string;
  product_id: string;
};

const PROMISES = [
  "Block social media, adult content & any distracting app",
  "Server-synced timer — no clock-cheating, no way out",
  "Anti-uninstall guard active during hard-lock sessions",
  "Integrated Safe Browser with URL-level filtering",
  "No ads, ever — enjoy IronLock uninterrupted",
];

export default function PaywallScreen() {
  const router = useRouter();
  // Auto-detected once on mount from device locale. No user toggle — the UI
  // shows exactly one currency based on where the device is registered.
  const [currency] = useState<"usd" | "inr">(() => detectCurrency());
  const [plans, setPlans] = useState<Plan[]>([]);
  const [dayPasses, setDayPasses] = useState<DayPass[]>([]);
  const [selected, setSelected] = useState<TierKey>("annual");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [iapReason, setIapReason] = useState<string | null>(null);
  // Live prices fetched straight from Google Play. When present, these
  // override the backend PRICING display so the paywall always mirrors the
  // Play checkout sheet (single source of truth = Play Console).
  const [livePrices, setLivePrices] = useState<Record<string, LivePrice>>({});
  // Interstitial ad — shown when a free user dismisses the paywall to
  // continue with the Soft Lock tier. Preloaded on mount so it's ready
  // to display without a network wait when the user hits "Continue free".
  // Premium & trial users never reach this trigger (paywall auto-bypass
  // sends them straight to /(tabs)), so the ad naturally only reaches
  // the free-tier audience.
  const interstitial = useInterstitialAd();

  useEffect(() => {
    analytics.logEvent("paywall_shown");
    // Kick off interstitial preload immediately — most paywall views
    // resolve either as a purchase (no ad) or as a dismiss (show ad),
    // so the load has a full session to warm up.
    interstitial.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load pricing.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const p = await api.pricing(currency);
        if (cancelled) return;
        const byTier = new Map(p.plans.map((pl: Plan) => [pl.tier, pl]));
        const ordered = TIER_ORDER.map((t) => byTier.get(t)).filter(Boolean) as Plan[];
        setPlans(ordered);
        // Day-pass section (may be absent on older backend versions —
        // handle gracefully).
        const rawPasses: any[] = Array.isArray((p as any).day_passes) ? (p as any).day_passes : [];
        setDayPasses(
          rawPasses.filter((d) => DAY_PASS_TIER_ORDER.includes(d.tier)) as DayPass[],
        );
      } catch {
        if (!cancelled) setErrorMsg("Couldn't load pricing. Check your connection.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currency]);

  useEffect(() => {
    (async () => {
      const av = await checkIAPAvailable();
      if (!av.available) setIapReason(av.reason);
    })();
  }, []);

  // Live Play Store prices (best-effort). If Play returns a price, it wins
  // over the backend PRICING dict. Falls back silently on iOS / preview /
  // non-Play devices where fetchLivePrices() returns {}.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const live = await fetchLivePrices();
        if (!cancelled) setLivePrices(live);
      } catch { /* keep backend fallback */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // Freemium exit — dismissing the paywall routes the user into the Soft
  // Lock (free-tier) experience instead of closing the app. The AdMob
  // rewarded-ad flow requires free users to exist; the previous
  // hard-paywall behavior contradicted that. Play Subscriptions policy is
  // still satisfied because (a) subscription is offered on the same
  // screen, (b) the dismiss button is clearly labelled, and (c) the free
  // experience is functional (Soft Lock — not a "trial with countdown"
  // dark pattern).
  const confirmDismiss = useCallback(() => {
    analytics.logEvent("paywall_dismiss_prompted");
    Alert.alert(
      "Continue with free version?",
      "The free version includes Soft Lock (up to 1 hour per session) with rewarded ads. Premium unlocks unlimited Hard Lock, anti-uninstall, and removes all ads.",
      [
        {
          text: "See plans",
          style: "cancel",
          onPress: () => analytics.logEvent("paywall_dismissed_stay"),
        },
        {
          text: "Continue free",
          onPress: () => {
            analytics.logEvent("paywall_dismissed_to_free");
            // Persist the choice so subsequent cold-starts route directly
            // to /(tabs) instead of bouncing back through /paywall.
            void saveOnboarding({ dismissedPaywall: true });
            // Also mark the post-trial paywall as acknowledged so the
            // Vault stops force-redirecting here every focus. The
            // trial-consumed status stays on the server — this flag is
            // purely a "don't nag" marker.
            void (async () => {
              try {
                const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
                await AsyncStorage.setItem("ironlock.trial_paywall_acknowledged", "1");
              } catch { /* non-fatal */ }
            })();
            // Fire interstitial BEFORE routing so the transition feels
            // like a natural ad break instead of an unexpected pop-up
            // on the Vault. Best-effort — cooldown/not-ready both fall
            // through silently to the /(tabs) route.
            void (async () => {
              try { await interstitial.show("paywall_dismiss"); }
              catch { /* ad failure never blocks routing */ }
              router.replace("/(tabs)" as any);
            })();
          },
        },
      ],
      { cancelable: true },
    );
  }, [router, interstitial]);

  // Android hardware back — surface the same dismiss dialog rather than
  // silently trapping the user (Play policy compliance).
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        analytics.logEvent("paywall_back_pressed");
        confirmDismiss();
        return true; // we handled it — the dialog is now on screen
      });
      return () => sub.remove();
    }, [confirmDismiss]),
  );

  // Silent premium status check on mount — if user has an active PAID
  // subscription (e.g. RTDN webhook fired while they were away), skip the
  // paywall. Trial users have `active: true` too, but we WANT them to reach
  // the paywall so they can upgrade before the trial expires. Without this
  // guard, tapping "UPGRADE" on the trial chip in the Vault bounces the
  // user right back to the Vault (auto-bypass fires on a trial-active user).
  useEffect(() => {
    (async () => {
      try {
        const id = await getOrCreateDeviceId();
        const st = await api.premiumStatus(id);
        if (st.active && !st.is_trial) {
          analytics.logEvent("paywall_auto_bypassed_active_premium");
          router.replace("/(tabs)");
        }
      } catch { /* silent — if we can't check, user must purchase */ }
    })();
  }, [router]);

  // Shared purchase pipeline — the main "CONTINUE" button uses the
  // currently-selected tier, but day-pass rows call this directly with
  // their own tier so users can one-tap a day pass without touching the
  // subscription selector.
  const doPurchase = useCallback(async (tier: TierKey) => {
    if (busy) return;
    setBusy(true);
    setBusyLabel("Opening Play Store…");
    setErrorMsg(null);
    // Capture locale/region once at the top so both success and failure
    // events tag the transaction with the same locale context.
    const purchaseContext = (() => {
      try {
        const locales = Localization.getLocales?.() ?? [];
        const l0 = locales[0] || {};
        return {
          country: (l0.regionCode || (Localization as any).region || "").toUpperCase() || null,
          locale: l0.languageTag || (Localization as any).locale || null,
          device_currency: (l0.currencyCode || (Localization as any).currency || "").toUpperCase() || null,
        };
      } catch {
        return { country: null, locale: null, device_currency: null };
      }
    })();
    analytics.logEvent("paywall_purchase_started", { tier, ...purchaseContext });
    try {
      const deviceId = await getOrCreateDeviceId();
      const result = await purchaseTier(tier);
      if (!result.ok) {
        setErrorMsg(result.error || "Purchase failed");
        const failPlan = plans.find((p) => p.tier === tier);
        const failLive = livePrices[TIER_TO_PRODUCT_ID[tier]];
        const failEvent = {
          tier,
          product_id: TIER_TO_PRODUCT_ID[tier],
          reason: (result.error || "unknown").slice(0, 80),
          error_code: result.errorCode || null,
          currency: failLive?.currency || (currency === "inr" ? "INR" : "USD"),
          price_micros: failLive?.amountMicros ?? (failPlan?.amount_minor ? failPlan.amount_minor * 10_000 : null),
          ...purchaseContext,
        };
        analytics.logEvent("paywall_purchase_failed", failEvent);
        mixpanel.track("paywall_purchase_failed", failEvent);
        return;
      }
      setBusyLabel("Verifying…");
      const verify = await api.googlePlayVerify({
        device_id: deviceId,
        product_id: result.productId!,
        purchase_token: result.purchaseToken!,
        is_subscription: !!result.isSubscription,
        receipt_dump: result.raw,
        original_json: result.originalJson,
        signature: result.signature,
      });
      // finishPurchase auto-consumes CONSUMABLE tiers (day passes) and
      // acks the rest as non-consumable — see iap.ts.
      await finishPurchase(result.raw, { productId: result.productId });
      analytics.logEvent("paywall_purchase_verified", { tier, verified: !!verify.verified });

      try {
        const live = livePrices[TIER_TO_PRODUCT_ID[tier]];
        const plan = plans.find((p) => p.tier === tier);
        const pass = dayPasses.find((p) => p.tier === tier);
        let amountMajor = 0;
        let priceMicros: number | null = null;
        let currencyCode = (currency === "inr" ? "INR" : "USD");
        if (live?.amountMicros && live.amountMicros > 0) {
          amountMajor = live.amountMicros / 1_000_000;
          priceMicros = live.amountMicros;
          if (live.currency) currencyCode = live.currency.toUpperCase();
        } else if (plan?.amount_minor) {
          amountMajor = plan.amount_minor / 100;
          priceMicros = plan.amount_minor * 10_000;
        } else if (pass?.amount_minor) {
          amountMajor = pass.amount_minor / 100;
          priceMicros = pass.amount_minor * 10_000;
        }
        mixpanel.track("paywall_purchase_completed", {
          tier,
          product_id: TIER_TO_PRODUCT_ID[tier],
          amount: amountMajor,
          price_micros: priceMicros,
          currency: currencyCode,
          verified: !!verify.verified,
          ...purchaseContext,
        });
        try { mixpanel.flush(); } catch { /* noop */ }
        // Only fire Revenue trackCharge on non-restore, fresh purchases.
        if (amountMajor > 0) {
          try { mixpanel.charge(amountMajor, { tier, currency: currencyCode }); } catch { /* noop */ }
        }
        mixpanel.peopleSet({
          premium_tier: tier,
          premium_verified: !!verify.verified,
          premium_country: purchaseContext.country,
          premium_currency: currencyCode,
        });
      } catch { /* analytics best-effort */ }

      // Re-poll premium status so `trackTrialLifecycle` can detect the
      // trial → active_paid transition and fire `trial_converted` NOW
      // instead of waiting for the next cold-start. Fire-and-forget.
      try {
        const idForLifecycle = await getOrCreateDeviceId();
        const freshStatus = await api.premiumStatus(idForLifecycle);
        void trackTrialLifecycle(freshStatus);
      } catch { /* noop */ }

      router.replace("/(tabs)");
    } catch (e: any) {
      setErrorMsg(e?.message || "Purchase failed. Please try again.");
      analytics.logEvent("paywall_purchase_error", { tier, ...purchaseContext });
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }, [busy, currency, dayPasses, livePrices, plans, router]);

  const buy = () => doPurchase(selected);

  const restore = async () => {
    if (busy) return;
    setBusy(true);
    setBusyLabel("Restoring…");
    setErrorMsg(null);
    analytics.logEvent("paywall_restore_started");
    // Capture locale context so restore events are cohortable by country
    // (parity with the buy() flow).
    const restoreContext = (() => {
      try {
        const locales = Localization.getLocales?.() ?? [];
        const l0 = locales[0] || {};
        return {
          country: (l0.regionCode || (Localization as any).region || "").toUpperCase() || null,
          locale: l0.languageTag || (Localization as any).locale || null,
          device_currency: (l0.currencyCode || (Localization as any).currency || "").toUpperCase() || null,
        };
      } catch {
        return { country: null, locale: null, device_currency: null };
      }
    })();
    try {
      const deviceId = await getOrCreateDeviceId();
      const results = await restorePurchases();
      let restoredOne = false;
      // Track each successfully-verified restored purchase as a
      // `paywall_purchase_completed` event so Mixpanel counts match
      // Play Console. Reinstalls / device-switches previously showed as
      // a purchase in Play but a missing event in Mixpanel — this fixes
      // the gap. `is_restore: true` lets you filter these out of your
      // "new subscribers" funnel if needed.
      for (const r of results) {
        if (!r.ok || !r.productId || !r.purchaseToken) continue;
        try {
          const v = await api.googlePlayVerify({
            device_id: deviceId,
            product_id: r.productId,
            purchase_token: r.purchaseToken,
            is_subscription: !!r.isSubscription,
            receipt_dump: r.raw,
            original_json: r.originalJson,
            signature: r.signature,
          });
          if (v.verified || v.signature_verified) {
            restoredOne = true;
            // Reverse-lookup tier from productId (buy() has `selected` in
            // scope; restore doesn't — the user picked nothing).
            let restoredTier: TierKey = "monthly";
            if (r.productId === TIER_TO_PRODUCT_ID.annual) restoredTier = "annual";
            else if (r.productId === TIER_TO_PRODUCT_ID.lifetime) restoredTier = "lifetime";
            else if (r.productId === TIER_TO_PRODUCT_ID.day1) restoredTier = "day1";
            else if (r.productId === TIER_TO_PRODUCT_ID.day3) restoredTier = "day3";
            else if (r.productId === TIER_TO_PRODUCT_ID.day7) restoredTier = "day7";

            const live = livePrices[r.productId];
            const plan = plans.find((p) => p.tier === restoredTier);
            let amountMajor = 0;
            let priceMicros: number | null = null;
            let currencyCode = (currency === "inr" ? "INR" : "USD");
            if (live?.amountMicros && live.amountMicros > 0) {
              amountMajor = live.amountMicros / 1_000_000;
              priceMicros = live.amountMicros;
              if (live.currency) currencyCode = live.currency.toUpperCase();
            } else if (plan?.amount_minor && plan.amount_minor > 0) {
              amountMajor = plan.amount_minor / 100;
              priceMicros = plan.amount_minor * 10_000;
            }
            // NOTE: we do NOT fire mixpanel.charge() on restore — that
            // would double-count revenue in Mixpanel Revenue Reports.
            // Original charge was already recorded when the user first
            // subscribed. We only fire the regular event so funnel counts
            // stay accurate.
            mixpanel.track("paywall_purchase_completed", {
              tier: restoredTier,
              product_id: r.productId,
              amount: amountMajor,
              price_micros: priceMicros,
              currency: currencyCode,
              verified: !!v.verified,
              is_restore: true,   // ← key distinguisher
              ...restoreContext,
            });
            try { mixpanel.flush(); } catch { /* noop */ }
            mixpanel.peopleSet({
              premium_tier: restoredTier,
              premium_verified: !!v.verified,
              premium_country: restoreContext.country,
              premium_currency: currencyCode,
            });
          }
        } catch {}
      }
      if (restoredOne) {
        analytics.logEvent("paywall_restore_success", restoreContext);
        // Also re-poll premium so trial→paid transition is captured.
        try {
          const idForLifecycle = await getOrCreateDeviceId();
          const freshStatus = await api.premiumStatus(idForLifecycle);
          void trackTrialLifecycle(freshStatus);
        } catch { /* noop */ }
        Alert.alert(
          "Purchase Restored",
          "Your IronLock premium is now active on this device.",
          [{ text: "Let's go", onPress: () => router.replace("/(tabs)") }],
        );
      } else {
        analytics.logEvent("paywall_restore_none", restoreContext);
        const firstErr = results.find((r) => !r.ok)?.error;
        Alert.alert(
          "No purchases to restore",
          firstErr ||
            "We couldn't find an active IronLock purchase on this Google account. If you believe this is a mistake, contact support.",
        );
      }
    } catch (e: any) {
      Alert.alert("Restore failed", e?.message || "Please try again.");
      analytics.logEvent("paywall_restore_error", restoreContext);
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
          gestureEnabled: false,   // block iOS swipe-back
          animation: "fade",
        }}
      />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        {/* Close button — Play Store Subscriptions policy requires a
            clearly visible dismiss control. Tapping it opens a confirmation
            dialog that lets the user either stay on the paywall or exit the
            app. Positioned in the top-right corner with a generous hitSlop
            so it's easy to tap on any screen size. */}
        <Pressable
          onPress={confirmDismiss}
          hitSlop={20}
          style={styles.closeBtn}
          accessibilityLabel="Close paywall"
          accessibilityRole="button"
          testID="paywall-close-button"
        >
          <Ionicons name="close" size={26} color={colors.textPrimary} />
        </Pressable>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          {/* Freemium banner — the app is fully usable on the free tier
              (Soft Lock + rewarded ads). Premium removes ads and unlocks
              Hard Lock. This copy is intentionally non-pressuring; Play
              Subscriptions policy penalizes "required to use" language on
              apps that DO offer a functional free tier. */}
          <View style={styles.reqBanner} testID="paywall-freemium-banner">
            <Ionicons name="star" size={16} color={colors.brand} />
            <Text style={styles.reqBannerText}>
              Free plan available · Premium unlocks the full experience
            </Text>
          </View>

          {/* Hero */}
          <View style={styles.hero}>
            <View style={styles.iconWrap}>
              <Ionicons name="lock-closed" size={32} color={colors.brand} />
            </View>
            <Text style={styles.title}>Unbreakable Discipline</Text>
            <Text style={styles.subtitle}>
              IronLock is a one-way commitment. Pick your plan.
            </Text>
          </View>

          {/* Value promises */}
          <View style={styles.promiseList}>
            {PROMISES.map((p) => (
              <View key={p} style={styles.promiseRow}>
                <Ionicons name="checkmark-circle" size={18} color={colors.brand} />
                <Text style={styles.promiseText}>{p}</Text>
              </View>
            ))}
          </View>

          {/* For traders — dedicated persona pitch for stock/crypto/forex
              users. Placed above the cross-platform banner because it's
              a specific value-prop hook. Free tier includes trading in
              the blocklist, but Premium unlocks unlimited multi-day locks
              AND the Market-Hours preset (schedule "no touch till close"). */}
          <View style={styles.tradersCard}>
            <View style={styles.tradersHeader}>
              <Ionicons name="trending-up" size={18} color={colors.brand} />
              <Text style={styles.tradersHeaderText}>FOR TRADERS</Text>
              <View style={styles.tradersNewBadge}>
                <Text style={styles.tradersNewBadgeText}>NEW</Text>
              </View>
            </View>
            <Text style={styles.tradersTitle}>Beat FOMO. Every session.</Text>
            <Text style={styles.tradersCopy}>
              78% of day traders lose money. Discipline is the edge. Seal Robinhood, Coinbase, Zerodha, TradingView & 70+ more with one tap — for the full 9:30–4 window.
            </Text>
            <View style={styles.tradersBullets}>
              <TraderBullet icon="calendar-outline" text="Market-Hours preset · US, India, UK, EU" />
              <TraderBullet icon="infinite-outline" text="Unlimited multi-day locks" premiumOnly />
              <TraderBullet icon="shield-checkmark-outline" text="Web-login bypass sealed (browsers + stores)" />
              <TraderBullet icon="analytics-outline" text="Also blocks TradingView, Investing, Bloomberg" />
            </View>
          </View>

          {/* Cross-platform expansion promise — reassures buyers that today's
              subscription covers tomorrow's iOS / Windows / Mac clients at no
              extra cost. Placed above tier cards for maximum influence on
              the buy decision. */}
          <View style={styles.crossPlatformBanner}>
            <View style={styles.crossPlatformIcons}>
              <Ionicons name="logo-apple" size={18} color={colors.brand} />
              <Ionicons name="logo-windows" size={16} color={colors.brand} />
              <Ionicons name="desktop-outline" size={18} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.crossPlatformTitle}>
                Coming soon for iOS, Windows & Mac
              </Text>
              <Text style={styles.crossPlatformSubtitle}>
                Included in your Premium — no extra charge, ever.
              </Text>
            </View>
          </View>

          {/* Currency toggle removed — auto-detected from device locale.
              Indian users see INR, everyone else sees USD. On real devices
              the live Play Store price (already in local currency) further
              overrides the display, so this is a fallback-only default. */}

          {/* Tier cards */}
          {loading ? (
            <ActivityIndicator color={colors.brand} style={{ marginVertical: space.xl }} />
          ) : (
            <>
              {/* Day passes — low-friction "just try it" section. Each row
                  is its own one-tap buy button (no shared selector), so
                  a trader who wants a single session can commit in one
                  tap. Hidden until pricing loads to avoid a layout flash. */}
              {dayPasses.length > 0 && (
                <View style={styles.dayPassSection} testID="paywall-day-passes">
                  <View style={styles.dayPassHeader}>
                    <Ionicons name="flash-outline" size={16} color={colors.brand} />
                    <Text style={styles.dayPassHeaderText}>TRY A DAY PASS</Text>
                    <View style={styles.dayPassNoCommitBadge}>
                      <Text style={styles.dayPassNoCommitText}>NO SUBSCRIPTION</Text>
                    </View>
                  </View>
                  <Text style={styles.dayPassHelp}>
                    One-time purchase · full premium · re-buy any time.
                  </Text>
                  <View style={styles.dayPassRows}>
                    {dayPasses.map((dp) => {
                      const live = livePrices[TIER_TO_PRODUCT_ID[dp.tier as TierKey]];
                      const display = live?.display || dp.amount_display;
                      const isBusyThisTier = busy && busyLabel !== "Restoring…";
                      return (
                        <Pressable
                          key={dp.tier}
                          onPress={() => doPurchase(dp.tier as TierKey)}
                          disabled={busy}
                          style={({ pressed }) => [
                            styles.dayPassRow,
                            pressed && !busy && styles.dayPassRowPressed,
                            busy && { opacity: 0.6 },
                          ]}
                          testID={`paywall-day-pass-${dp.tier}`}
                        >
                          <View style={styles.dayPassLeft}>
                            <Text style={styles.dayPassDuration}>
                              {dp.duration_days}{" "}
                              <Text style={styles.dayPassDurationUnit}>
                                {dp.duration_days === 1 ? "DAY" : "DAYS"}
                              </Text>
                            </Text>
                            <Text style={styles.dayPassSub}>Full premium access</Text>
                          </View>
                          <View style={styles.dayPassRight}>
                            <Text style={styles.dayPassPrice}>{display}</Text>
                            <View style={styles.dayPassBuyChip}>
                              {isBusyThisTier ? (
                                <ActivityIndicator color="#FFFFFF" size="small" />
                              ) : (
                                <Text style={styles.dayPassBuyText}>BUY</Text>
                              )}
                            </View>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={styles.dayPassDivider}>
                    <View style={styles.dayPassDividerLine} />
                    <Text style={styles.dayPassDividerText}>OR SAVE WITH A PLAN</Text>
                    <View style={styles.dayPassDividerLine} />
                  </View>
                </View>
              )}
              <View style={styles.tiers}>
              {plans.map((pl) => {
                const active = selected === pl.tier;
                // Prefer Google Play's live formatted price when we have it —
                // that's the number the user will actually see on the Play
                // checkout sheet. Falls back to the backend-provided display
                // (used in Expo Go / iOS / when Play SKU cache is cold).
                const live = livePrices[TIER_TO_PRODUCT_ID[pl.tier]];
                const priceDisplay = live?.display || pl.amount_display;
                // Rebuild trial copy from live price when possible so the "1
                // month free, then ₹999/year" string never drifts from Play.
                const trialCopy =
                  pl.tier === "annual" && live?.display
                    ? `1 month free, then ${live.display}/year`
                    : pl.trial_copy;
                return (
                  <Pressable
                    key={pl.tier}
                    style={[styles.tierCard, active && styles.tierCardActive]}
                    onPress={() => {
                      setSelected(pl.tier);
                      // Drop-off signal: track WHICH plan the user last
                      // considered before quitting the paywall.
                      mixpanel.track("paywall_plan_selected", {
                        tier: pl.tier,
                        price_display: priceDisplay,
                        currency: currency,
                      });
                    }}
                    testID={`paywall-tier-${pl.tier}`}
                  >
                    <View style={styles.tierHeader}>
                      <Text style={[styles.tierLabel, active && styles.tierLabelActive]}>{pl.label}</Text>
                      {!!pl.badge && (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{pl.badge}</Text>
                        </View>
                      )}
                    </View>
                    <View style={styles.tierPriceRow}>
                      <Text style={styles.tierPrice}>{priceDisplay}</Text>
                      <Text style={styles.tierBilling}>{" " + pl.billing}</Text>
                    </View>
                    {!!trialCopy && (
                      <Text style={styles.trialCopy}>{trialCopy}</Text>
                    )}
                    <View
                      style={[styles.radio, active && styles.radioActive]}
                      pointerEvents="none"
                    >
                      {active && <View style={styles.radioDot} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            </>
          )}

          {!!errorMsg && (
            <Text style={styles.error}>{errorMsg}</Text>
          )}
          {!!iapReason && (
            <Text style={styles.notice}>{iapReason}</Text>
          )}
        </ScrollView>

        {/* Sticky CTA */}
        <View style={styles.cta}>
          <Pressable
            style={[styles.primaryBtn, busy && styles.primaryBtnDisabled]}
            onPress={buy}
            disabled={busy || loading}
            testID="paywall-buy-button"
          >
            {busy ? (
              <>
                <ActivityIndicator color="#fff" />
                <Text style={styles.primaryBtnText}>{busyLabel || "Working…"}</Text>
              </>
            ) : (
              <Text style={styles.primaryBtnText}>
                {selected === "annual" ? "START 1-MONTH FREE TRIAL" : "CONTINUE"}
              </Text>
            )}
          </Pressable>
          <Pressable onPress={restore} disabled={busy} style={styles.restoreBtn} testID="paywall-restore-button">
            <Text style={styles.restoreText}>Restore Purchases</Text>
          </Pressable>
          {/* Explicit "continue free" escape hatch — the AdMob rewarded-ads
              monetization model requires free users to reach the Dashboard.
              This is the visible secondary path (X button + hardware back
              also route here via confirmDismiss). Deliberately subdued so
              the Premium CTA remains dominant. */}
          <Pressable
            onPress={confirmDismiss}
            disabled={busy}
            style={styles.freeLinkBtn}
            testID="paywall-continue-free-button"
          >
            <Text style={styles.freeLinkText}>
              Continue with free version (Soft Lock + ads)
            </Text>
          </Pressable>
          <Text style={styles.legalCopy}>
            Cancel anytime in Google Play. By continuing you accept our{" "}
            <Text style={styles.legalLink} onPress={() => router.push("/data-deletion")}>Terms &amp; Privacy Policy</Text>.
          </Text>
        </View>
      </SafeAreaView>
    </>
  );
}

// Small render helper — kept out of the main component so we don't
// pollute its closure. Icon-first bullet with an optional "Premium"
// suffix chip for perks that gate behind the subscription.
function TraderBullet({ icon, text, premiumOnly }: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  text: string;
  premiumOnly?: boolean;
}) {
  return (
    <View style={styles.traderBulletRow}>
      <Ionicons name={icon} size={16} color={colors.textSecondary} />
      <Text style={styles.traderBulletText}>{text}</Text>
      {premiumOnly && (
        <View style={styles.premiumChip}>
          <Text style={styles.premiumChipText}>PREMIUM</Text>
        </View>
      )}
    </View>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  // Dismiss (X) button — absolute so it floats above the ScrollView but stays
  // inside the SafeAreaView. 44px hit target satisfies iOS/Android a11y.
  closeBtn: {
    position: "absolute",
    top: Platform.select({ ios: 8, android: 12, default: 12 }),
    right: 12,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  // "Subscription required" banner — sits at the very top of the scroll,
  // uses brand-tinted background so it reads as informational, not error.
  reqBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.brand + "14",
    borderWidth: 1,
    borderColor: colors.brand + "33",
    marginTop: space.md,
    marginBottom: space.sm,
  },
  reqBannerText: {
    ...typography.caption,
    color: colors.brand,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  scroll: { paddingHorizontal: space.xl, paddingBottom: space.xxl },
  hero: { alignItems: "center", paddingTop: space.xl, paddingBottom: space.lg },
  iconWrap: {
    width: 64, height: 64, borderRadius: 32,
    backgroundColor: colors.brand + "1A",
    alignItems: "center", justifyContent: "center",
    marginBottom: space.md,
  },
  title: { ...typography.h1, color: colors.textPrimary, textAlign: "center" },
  subtitle: { ...typography.body, color: colors.textSecondary, textAlign: "center", marginTop: space.xs, paddingHorizontal: space.md },
  promiseList: { gap: space.sm, marginTop: space.md, marginBottom: space.lg },
  promiseRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  promiseText: { ...typography.body, color: colors.textSecondary, flex: 1 },
  crossPlatformBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: space.md,
    marginBottom: space.md,
    backgroundColor: colors.brand + "12",
    borderWidth: 1,
    borderColor: colors.brand + "44",
    borderRadius: radii.lg,
  },
  crossPlatformIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.brand + "44",
    paddingVertical: 2,
  },
  crossPlatformTitle: {
    color: colors.brand,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  crossPlatformSubtitle: {
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  currencyRow: {
    flexDirection: "row",
    alignSelf: "center",
    gap: 6,
    padding: 4,
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  currencyPill: { paddingHorizontal: 18, paddingVertical: 6, borderRadius: radii.pill },
  currencyPillActive: { backgroundColor: colors.brand },
  currencyText: { color: colors.textSecondary, fontWeight: "700", fontSize: 12, letterSpacing: 1 },
  currencyTextActive: { color: "#fff" },
  tiers: { gap: space.sm, marginTop: space.sm },
  // ---- Day-pass section ------------------------------------------------
  dayPassSection: {
    marginTop: space.sm,
    marginBottom: space.md,
  },
  dayPassHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  dayPassHeaderText: {
    ...typography.label,
    color: colors.brand,
    letterSpacing: 1.6,
    fontSize: 12,
  },
  dayPassNoCommitBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.brandDim,
    borderWidth: 1,
    borderColor: colors.borderActive,
    marginLeft: 4,
  },
  dayPassNoCommitText: {
    color: colors.brand,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 1,
  },
  dayPassHelp: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: space.sm,
  },
  dayPassRows: { gap: 8 },
  dayPassRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingVertical: 14,
    paddingHorizontal: space.md,
    minHeight: 64,
  },
  dayPassRowPressed: {
    borderColor: colors.brand,
    backgroundColor: colors.brandDim,
  },
  dayPassLeft: { flex: 1 },
  dayPassDuration: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  dayPassDurationUnit: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textSecondary,
    letterSpacing: 1.2,
  },
  dayPassSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  dayPassRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  dayPassPrice: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  dayPassBuyChip: {
    backgroundColor: colors.brand,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: radii.pill,
    minWidth: 60,
    alignItems: "center",
    justifyContent: "center",
  },
  dayPassBuyText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
  },
  dayPassDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: space.lg,
    marginBottom: space.sm,
  },
  dayPassDividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  dayPassDividerText: {
    ...typography.label,
    color: colors.textTertiary,
    letterSpacing: 1.5,
    fontSize: 10,
  },
  tierCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: space.md,
    backgroundColor: colors.surface,
    position: "relative",
    paddingRight: space.xl + 8,
  },
  tierCardActive: {
    borderColor: colors.brand,
    borderWidth: 2,
    backgroundColor: colors.brand + "0A",
  },
  tierHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tierLabel: { ...typography.h3, color: colors.textPrimary },
  tierLabelActive: { color: colors.brand },
  badge: {
    backgroundColor: colors.brand,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  badgeText: { color: "#fff", fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  tierPriceRow: { flexDirection: "row", alignItems: "baseline", marginTop: 4 },
  tierPrice: { ...typography.h2, color: colors.textPrimary },
  tierBilling: { ...typography.caption, color: colors.textSecondary },
  trialCopy: { ...typography.caption, color: colors.brand, marginTop: 4, fontWeight: "600" },
  radio: {
    position: "absolute",
    right: space.md,
    top: "50%",
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -11,
  },
  radioActive: { borderColor: colors.brand },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand },
  error: { color: colors.nuclear, textAlign: "center", marginTop: space.md, ...typography.caption },
  notice: { color: colors.textTertiary, textAlign: "center", marginTop: space.sm, ...typography.caption, fontStyle: "italic" },
  cta: {
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    paddingBottom: Platform.select({ ios: 0, android: space.md, default: space.md }),
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    gap: space.sm,
  },
  primaryBtn: {
    backgroundColor: colors.brand,
    paddingVertical: 16,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 10,
  },
  primaryBtnDisabled: { opacity: 0.7 },
  primaryBtnText: { color: "#fff", fontWeight: "800", letterSpacing: 1.5, fontSize: 14 },
  restoreBtn: { alignItems: "center", paddingVertical: 8 },
  restoreText: { color: colors.textSecondary, fontSize: 13, textDecorationLine: "underline" },
  freeLinkBtn: { alignItems: "center", paddingVertical: 8 },
  freeLinkText: { color: colors.textTertiary, fontSize: 12, textDecorationLine: "underline" },
  legalCopy: { color: colors.textTertiary, textAlign: "center", fontSize: 11, marginTop: 4, lineHeight: 16 },
  legalLink: { color: colors.brand, textDecorationLine: "underline" },
  // ==== For-Traders section ====
  tradersCard: {
    backgroundColor: colors.brandSoft,
    borderColor: colors.brand,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: space.md,
    marginBottom: space.md,
  },
  tradersHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  tradersHeaderText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.4,
    color: colors.brand,
  },
  tradersNewBadge: {
    backgroundColor: colors.brand,
    borderRadius: radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tradersNewBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  tradersTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.textPrimary,
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  tradersCopy: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: space.sm,
  },
  tradersBullets: {
    gap: 8,
    marginTop: 4,
  },
  traderBulletRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  traderBulletText: {
    flex: 1,
    fontSize: 13,
    color: colors.textPrimary,
  },
  premiumChip: {
    backgroundColor: colors.brand,
    borderRadius: radii.pill,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  premiumChipText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.6,
  },

});
