// Hard paywall — users cannot reach the main app without a valid subscription
// or lifetime purchase. Shown:
//   1. After onboarding completes (permissions.tsx routes here).
//   2. On every cold start when premium is not active (index.tsx routes here).
//
// UX contract:
//   * No back-navigation to /(tabs). Android back opens the dismiss dialog.
//   * Three tiers: Monthly, Annual (with 1-month free trial), Lifetime.
//   * Annual is the recommended default (biggest LTV + trial anchor).
//   * "Restore Purchases" is required by Google Play policy.
//   * Screen is Stack-hosted with gesture disabled + hidden header.
//
// The visual layer follows the production design supplied by the product
// owner; all pricing/purchase/restore/analytics wiring is preserved.

import { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Alert,
  BackHandler,
  StatusBar,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as Localization from "expo-localization";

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

// ---- Design palette (from supplied production design) ------------------
const BLUE = "#347FEA";
const NAVY = "#101A2E";
const TEXT = "#4D5C70";
const MUTED = "#9AA8BB";
const BG = "#FFFFFF";
const CARD = "#F7F8FB";
const BORDER = "#E3E7ED";
const LIGHT_BLUE = "#F0F6FF";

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

const TIER_ORDER: TierKey[] = ["annual", "monthly", "lifetime", "trader_pro", "trader_pro_monthly"];

// Auto-detect the user's currency from device locale/region. Indian users
// see INR, everyone else sees USD. This is a display-only default — the
// actual charge amount always comes from Play Store's live localized price.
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
const TIER_TO_PRODUCT_ID: Record<TierKey, string> = {
  monthly: "ironlock_monthly",
  annual: "ironlock_annual",
  lifetime: "ironlock_lifetime",
  trader_pro: "ironlock_traderpro",
  trader_pro_monthly: "traderpro_monthly",
  day1: "ironlock_1d",
  day3: "ironlock_3d",
  day7: "ironlock_7d",
};

// Day-pass tiers rendered as a low-friction section above the main plan
// cards. Each is a Google Play CONSUMABLE one-time product.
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
  "Block social media, adult content & distracting apps",
  "Server-synced timer — no clock-cheating, no way out",
  "Anti-uninstall guard during hard-lock sessions",
  "Integrated Safe Browser with URL-level filtering",
  "No ads, ever — enjoy IronLock uninterrupted",
];

const TRADER_FEATURES = [
  "Market-hours presets · US, India, UK, EU",
  "Unlimited multi-day locks",
  "Web-login bypass sealed",
  "Blocks TradingView, Investing & Bloomberg",
];

export default function PaywallScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ context?: string; plan?: string }>();
  const destination = params.context === "onboarding" ? "/onboarding-intro" : "/(tabs)";
  const [currency] = useState<"usd" | "inr">(() => detectCurrency());
  const [plans, setPlans] = useState<Plan[]>([]);
  const [dayPasses, setDayPasses] = useState<DayPass[]>([]);
  const [selected, setSelected] = useState<TierKey>(params.plan === "monthly" ? "monthly" : "annual");
  const [showDayPasses, setShowDayPasses] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [iapReason, setIapReason] = useState<string | null>(null);
  const [livePrices, setLivePrices] = useState<Record<string, LivePrice>>({});
  const interstitial = useInterstitialAd();

  useEffect(() => {
    analytics.logEvent("paywall_shown");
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

  // Live Play Store prices (best-effort). If Play returns a price, it wins.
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
  // Lock (free-tier) experience instead of closing the app.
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
            void saveOnboarding({ dismissedPaywall: true });
            void (async () => {
              try {
                const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
                await AsyncStorage.setItem("ironlock.trial_paywall_acknowledged", "1");
              } catch { /* non-fatal */ }
            })();
            void (async () => {
              try { await interstitial.show("paywall_dismiss"); }
              catch { /* ad failure never blocks routing */ }
              router.replace(destination);
            })();
          },
        },
      ],
      { cancelable: true },
    );
  }, [router, interstitial, destination]);

  // Android hardware back — surface the dismiss dialog.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        analytics.logEvent("paywall_back_pressed");
        confirmDismiss();
        return true;
      });
      return () => sub.remove();
    }, [confirmDismiss]),
  );

  // Silent premium status check on mount — bypass paywall for active PAID.
  useEffect(() => {
    (async () => {
      try {
        const id = await getOrCreateDeviceId();
        const st = await api.premiumStatus(id);
        if (st.active && !st.is_trial) {
          analytics.logEvent("paywall_auto_bypassed_active_premium");
          router.replace(destination);
        }
      } catch { /* silent */ }
    })();
  }, [router, destination]);

  // Shared purchase pipeline.
  const doPurchase = useCallback(async (tier: TierKey) => {
    if (busy) return;
    setBusy(true);
    setBusyLabel("Opening Play Store…");
    setErrorMsg(null);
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

      try {
        const idForLifecycle = await getOrCreateDeviceId();
        const freshStatus = await api.premiumStatus(idForLifecycle);
        void trackTrialLifecycle(freshStatus);
      } catch { /* noop */ }

      router.replace(destination);
    } catch (e: any) {
      setErrorMsg(e?.message || "Purchase failed. Please try again.");
      analytics.logEvent("paywall_purchase_error", { tier, ...purchaseContext });
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }, [busy, currency, dayPasses, livePrices, plans, router, destination]);

  const buy = () => doPurchase(selected);

  const restore = async () => {
    if (busy) return;
    setBusy(true);
    setBusyLabel("Restoring…");
    setErrorMsg(null);
    analytics.logEvent("paywall_restore_started");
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
            mixpanel.track("paywall_purchase_completed", {
              tier: restoredTier,
              product_id: r.productId,
              amount: amountMajor,
              price_micros: priceMicros,
              currency: currencyCode,
              verified: !!v.verified,
              is_restore: true,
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
        try {
          const idForLifecycle = await getOrCreateDeviceId();
          const freshStatus = await api.premiumStatus(idForLifecycle);
          void trackTrialLifecycle(freshStatus);
        } catch { /* noop */ }
        Alert.alert(
          "Purchase Restored",
          "Your IronLock premium is now active on this device.",
          [{ text: "Let's go", onPress: () => router.replace(destination) }],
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

  const ctaLabel =
    selected === "annual"
      ? "START 1-MONTH FREE TRIAL"
      : selected === "lifetime"
      ? "GET LIFETIME ACCESS"
      : "CONTINUE";

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
          gestureEnabled: false,
          animation: "fade",
        }}
      />
      <StatusBar barStyle="dark-content" backgroundColor={BG} />
      <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
        {/* HEADER */}
        <View style={styles.header}>
          <View />
          <Pressable
            onPress={confirmDismiss}
            hitSlop={20}
            style={styles.closeButton}
            accessibilityLabel="Close paywall"
            accessibilityRole="button"
            testID="paywall-close-button"
          >
            <Text style={styles.closeText}>×</Text>
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* FREE PLAN MESSAGE */}
          <View style={styles.freePlanBanner} testID="paywall-freemium-banner">
            <View style={styles.starCircle}>
              <Text style={styles.star}>★</Text>
            </View>
            <Text style={styles.freePlanText}>
              Free plan available · Premium unlocks the full experience
            </Text>
          </View>

          {/* HERO */}
          <View style={styles.hero}>
            <View style={styles.heroIcon}>
              <Text style={styles.lockEmoji}>🔒</Text>
            </View>
            <Text style={styles.heroTitle}>Unbreakable Discipline</Text>
            <Text style={styles.heroSubtitle}>
              IronLock is a one-way commitment.{"\n"}
              Pick your plan.
            </Text>
          </View>

          {/* BENEFITS */}
          <View style={styles.benefitsContainer}>
            {PROMISES.map((benefit, index) => (
              <View key={index} style={styles.benefitRow}>
                <View style={styles.checkCircle}>
                  <Text style={styles.checkText}>✓</Text>
                </View>
                <Text style={styles.benefitText}>{benefit}</Text>
              </View>
            ))}
          </View>

          {/* TRADER SECTION */}
          <View style={styles.traderCard}>
            <View style={styles.traderHeader}>
              <Text style={styles.traderArrow}>↗</Text>
              <Text style={styles.traderLabel}>FOR TRADERS</Text>
              <View style={styles.newBadge}>
                <Text style={styles.newBadgeText}>NEW</Text>
              </View>
            </View>
            <Text style={styles.traderTitle}>Beat FOMO. Every session.</Text>
            <Text style={styles.traderDescription}>
              Discipline is the edge. Seal your trading apps during market
              hours and prevent revenge trading, FOMO entries and
              over-trading.
            </Text>
            <View style={styles.traderFeatures}>
              {TRADER_FEATURES.map((feature, index) => (
                <View key={index} style={styles.traderFeatureRow}>
                  <Text style={styles.traderBullet}>
                    {index === 0 ? "▦" : index === 1 ? "∞" : index === 2 ? "◇" : "⌁"}
                  </Text>
                  <Text style={styles.traderFeatureText}>{feature}</Text>
                </View>
              ))}
            </View>
            <View style={styles.premiumBadge}>
              <Text style={styles.premiumBadgeText}>PREMIUM</Text>
            </View>
          </View>

          {/* CROSS PLATFORM */}
          <View style={styles.platformCard}>
            <View style={styles.platformIcons}>
              <Text style={styles.platformIcon}>●</Text>
              <Text style={styles.platformIcon}>▦</Text>
              <Text style={styles.platformIcon}>▰</Text>
            </View>
            <View style={styles.platformTextContainer}>
              <Text style={styles.platformTitle}>
                Coming soon for iOS, Windows & Mac
              </Text>
              <Text style={styles.platformSubtitle}>
                Included in your Premium — no extra charge, ever.
              </Text>
            </View>
          </View>

          {loading ? (
            <ActivityIndicator color={BLUE} style={{ marginVertical: 30 }} />
          ) : (
            <>
              {/* DAY PASSES */}
              {dayPasses.length > 0 && (
                <>
                  <Pressable
                    onPress={() => setShowDayPasses(!showDayPasses)}
                    style={styles.dayPassHeader}
                    testID="paywall-day-passes"
                  >
                    <View style={styles.dayPassHeaderLeft}>
                      <Text style={styles.lightning}>ϟ</Text>
                      <Text style={styles.dayPassTitle}>TRY A DAY PASS</Text>
                      <View style={styles.noSubscriptionBadge}>
                        <Text style={styles.noSubscriptionText}>NO SUBSCRIPTION</Text>
                      </View>
                    </View>
                    <Text style={styles.chevron}>{showDayPasses ? "⌃" : "⌄"}</Text>
                  </Pressable>
                  <Text style={styles.dayPassSubtitle}>
                    One-time purchase · full premium · re-buy any time.
                  </Text>

                  {showDayPasses && (
                    <View style={styles.dayPassContainer}>
                      {dayPasses.map((dp) => {
                        const live = livePrices[TIER_TO_PRODUCT_ID[dp.tier as TierKey]];
                        const display = live?.display || dp.amount_display;
                        const isBusyThisTier = busy && busyLabel !== "Restoring…";
                        return (
                          <View key={dp.tier} style={styles.dayPassCard}>
                            <View>
                              <View style={styles.dayPassTitleRow}>
                                <Text style={styles.dayPassNumber}>{dp.duration_days}</Text>
                                <Text style={styles.dayPassUnit}>
                                  {dp.duration_days === 1 ? "DAY" : "DAYS"}
                                </Text>
                              </View>
                              <Text style={styles.dayPassDescription}>
                                Full premium access
                              </Text>
                            </View>
                            <View style={styles.dayPassPurchase}>
                              <Text style={styles.dayPassPrice}>{display}</Text>
                              <Pressable
                                disabled={busy}
                                style={styles.buyButton}
                                onPress={() => doPurchase(dp.tier as TierKey)}
                                testID={`paywall-day-pass-${dp.tier}`}
                              >
                                {isBusyThisTier ? (
                                  <ActivityIndicator color="#FFFFFF" size="small" />
                                ) : (
                                  <Text style={styles.buyButtonText}>BUY</Text>
                                )}
                              </Pressable>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {/* DIVIDER */}
                  <View style={styles.dividerContainer}>
                    <View style={styles.divider} />
                    <Text style={styles.dividerText}>OR SAVE WITH A PLAN</Text>
                    <View style={styles.divider} />
                  </View>
                </>
              )}

              {/* PLAN CARDS */}
              {plans.map((pl) => {
                const active = selected === pl.tier;
                const live = livePrices[TIER_TO_PRODUCT_ID[pl.tier]];
                const priceDisplay = live?.display || pl.amount_display;
                const trialCopy =
                  pl.tier === "annual" && live?.display
                    ? `1 month free, then ${live.display}/year`
                    : pl.trial_copy;
                return (
                  <Pressable
                    key={pl.tier}
                    onPress={() => {
                      setSelected(pl.tier);
                      mixpanel.track("paywall_plan_selected", {
                        tier: pl.tier,
                        price_display: priceDisplay,
                        currency,
                      });
                    }}
                    style={[styles.planCard, active && styles.selectedPlanCard]}
                    testID={`paywall-tier-${pl.tier}`}
                  >
                    <View style={styles.planTopRow}>
                      <Text style={[styles.planTitle, active && styles.selectedPlanTitle]}>
                        {pl.label}
                      </Text>
                      {!!pl.badge && (
                        <View style={styles.planBadge}>
                          <Text style={styles.planBadgeText}>{pl.badge}</Text>
                        </View>
                      )}
                    </View>
                    <View style={styles.priceRow}>
                      <Text style={styles.planPrice}>{priceDisplay}</Text>
                      <Text style={styles.planSuffix}>{pl.billing}</Text>
                    </View>
                    {!!trialCopy && (
                      <Text style={styles.planDescription}>{trialCopy}</Text>
                    )}
                    <View style={[styles.radio, active && styles.radioSelected]} pointerEvents="none">
                      {active && <View style={styles.radioInner} />}
                    </View>
                  </Pressable>
                );
              })}
            </>
          )}

          {!!errorMsg && <Text style={styles.error}>{errorMsg}</Text>}
          {!!iapReason && <Text style={styles.notice}>{iapReason}</Text>}

          {/* CTA AREA */}
          <View style={styles.bottomArea}>
            <Pressable
              style={[styles.mainCTA, busy && styles.ctaDisabled]}
              onPress={buy}
              disabled={busy || loading}
              testID="paywall-buy-button"
            >
              {busy ? (
                <>
                  <ActivityIndicator color="#FFFFFF" />
                  <Text style={styles.mainCTAText}>{busyLabel || "Working…"}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.mainCTAText}>{ctaLabel}</Text>
                  <Text style={styles.ctaArrow}>→</Text>
                </>
              )}
            </Pressable>

            <Pressable onPress={restore} disabled={busy} testID="paywall-restore-button">
              <Text style={styles.restoreText}>Restore Purchases</Text>
            </Pressable>

            <Pressable onPress={confirmDismiss} disabled={busy} testID="paywall-continue-free-button">
              <Text style={styles.freeVersionText}>
                Continue with free version (Soft Lock + ads)
              </Text>
            </Pressable>

            <Text style={styles.legalText}>
              Cancel anytime in Google Play. By continuing you accept our{" "}
              <Text style={styles.linkText} onPress={() => router.push("/data-deletion")}>
                Terms & Privacy Policy
              </Text>
              .
            </Text>
          </View>

          <View style={styles.bottomSpacing} />
        </ScrollView>
      </SafeAreaView>
    </>
  );
}

/* =====================================================
   STYLES
===================================================== */
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BG,
  },
  header: {
    height: 58,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
  },
  closeButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#F7F8FA",
    borderWidth: 1,
    borderColor: "#E1E5EA",
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: {
    fontSize: 39,
    lineHeight: 42,
    fontWeight: "300",
    color: NAVY,
    marginTop: -3,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 30,
  },
  /* FREE PLAN */
  freePlanBanner: {
    minHeight: 56,
    borderRadius: 30,
    backgroundColor: LIGHT_BLUE,
    borderWidth: 1,
    borderColor: "#C8DCFA",
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 38,
  },
  starCircle: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  star: {
    fontSize: 25,
    color: BLUE,
  },
  freePlanText: {
    flex: 1,
    color: BLUE,
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 21,
  },
  /* HERO */
  hero: {
    alignItems: "center",
    paddingHorizontal: 15,
  },
  heroIcon: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: "#EDF4FF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 25,
  },
  lockEmoji: {
    fontSize: 48,
  },
  heroTitle: {
    fontSize: 39,
    lineHeight: 46,
    color: NAVY,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: -1.1,
  },
  heroSubtitle: {
    marginTop: 13,
    color: TEXT,
    fontSize: 20,
    lineHeight: 29,
    textAlign: "center",
    fontWeight: "400",
  },
  /* BENEFITS */
  benefitsContainer: {
    marginTop: 40,
    marginBottom: 30,
  },
  benefitRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 20,
  },
  checkCircle: {
    width: 29,
    height: 29,
    borderRadius: 15,
    backgroundColor: BLUE,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 13,
    marginTop: 2,
  },
  checkText: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "800",
  },
  benefitText: {
    flex: 1,
    color: TEXT,
    fontSize: 19,
    lineHeight: 27,
  },
  /* TRADER CARD */
  traderCard: {
    backgroundColor: "#F5F9FF",
    borderWidth: 1.5,
    borderColor: BLUE,
    borderRadius: 27,
    padding: 22,
    marginTop: 10,
    marginBottom: 18,
  },
  traderHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  traderArrow: {
    color: BLUE,
    fontSize: 27,
    marginRight: 9,
    fontWeight: "700",
  },
  traderLabel: {
    color: BLUE,
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  newBadge: {
    marginLeft: 10,
    backgroundColor: BLUE,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 15,
  },
  newBadgeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  traderTitle: {
    color: NAVY,
    fontSize: 25,
    lineHeight: 31,
    fontWeight: "800",
    marginBottom: 10,
  },
  traderDescription: {
    color: TEXT,
    fontSize: 17,
    lineHeight: 25,
  },
  traderFeatures: {
    marginTop: 17,
  },
  traderFeatureRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 13,
  },
  traderBullet: {
    width: 28,
    color: TEXT,
    fontSize: 21,
    marginTop: -2,
  },
  traderFeatureText: {
    flex: 1,
    color: NAVY,
    fontSize: 16,
    lineHeight: 23,
  },
  premiumBadge: {
    alignSelf: "flex-end",
    backgroundColor: BLUE,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginTop: -5,
  },
  premiumBadgeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  /* PLATFORMS */
  platformCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0F6FF",
    borderRadius: 25,
    borderWidth: 1,
    borderColor: "#C6DBF8",
    padding: 20,
    marginBottom: 30,
  },
  platformIcons: {
    width: 90,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingRight: 12,
    borderRightWidth: 1,
    borderRightColor: "#C8D9EF",
  },
  platformIcon: {
    color: BLUE,
    fontSize: 24,
    fontWeight: "700",
  },
  platformTextContainer: {
    flex: 1,
    paddingLeft: 16,
  },
  platformTitle: {
    color: BLUE,
    fontSize: 17,
    lineHeight: 23,
    fontWeight: "800",
  },
  platformSubtitle: {
    color: TEXT,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 5,
  },
  /* DAY PASSES */
  dayPassHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dayPassHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    flex: 1,
  },
  lightning: {
    color: BLUE,
    fontSize: 29,
    fontWeight: "700",
    marginRight: 9,
  },
  dayPassTitle: {
    color: BLUE,
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: 1.7,
  },
  noSubscriptionBadge: {
    marginLeft: 9,
    marginTop: 2,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: "#A4C4EE",
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  noSubscriptionText: {
    color: BLUE,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  chevron: {
    color: BLUE,
    fontSize: 25,
    paddingLeft: 10,
  },
  dayPassSubtitle: {
    color: TEXT,
    fontSize: 16,
    lineHeight: 23,
    marginTop: 6,
    marginBottom: 15,
  },
  dayPassContainer: {
    gap: 12,
  },
  dayPassCard: {
    minHeight: 130,
    backgroundColor: CARD,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 18,
    paddingVertical: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dayPassTitleRow: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  dayPassNumber: {
    color: NAVY,
    fontSize: 35,
    fontWeight: "800",
  },
  dayPassUnit: {
    color: TEXT,
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 1.3,
    marginLeft: 8,
  },
  dayPassDescription: {
    color: TEXT,
    fontSize: 15,
    marginTop: 3,
  },
  dayPassPurchase: {
    flexDirection: "row",
    alignItems: "center",
  },
  dayPassPrice: {
    color: NAVY,
    fontSize: 23,
    fontWeight: "800",
    marginRight: 10,
  },
  buyButton: {
    minWidth: 103,
    height: 52,
    paddingHorizontal: 20,
    borderRadius: 28,
    backgroundColor: BLUE,
    alignItems: "center",
    justifyContent: "center",
  },
  buyButtonText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: 1,
  },
  /* DIVIDER */
  dividerContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 32,
  },
  divider: {
    height: 1,
    flex: 1,
    backgroundColor: "#E5E8ED",
  },
  dividerText: {
    color: MUTED,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 1.8,
    marginHorizontal: 14,
  },
  /* PLANS */
  planCard: {
    minHeight: 132,
    backgroundColor: CARD,
    borderRadius: 25,
    borderWidth: 1.5,
    borderColor: BORDER,
    paddingHorizontal: 20,
    paddingVertical: 18,
    marginBottom: 14,
    position: "relative",
  },
  selectedPlanCard: {
    borderWidth: 2.5,
    borderColor: BLUE,
    backgroundColor: "#F6FAFF",
  },
  planTopRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 50,
  },
  planTitle: {
    color: NAVY,
    fontSize: 20,
    fontWeight: "500",
  },
  selectedPlanTitle: {
    color: BLUE,
  },
  planBadge: {
    backgroundColor: BLUE,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 17,
    marginLeft: 10,
  },
  planBadgeText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    marginTop: 13,
  },
  planPrice: {
    color: NAVY,
    fontSize: 32,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  planSuffix: {
    color: TEXT,
    fontSize: 17,
    fontWeight: "500",
    marginLeft: 7,
  },
  planDescription: {
    color: BLUE,
    fontSize: 16,
    fontWeight: "700",
    marginTop: 7,
  },
  radio: {
    position: "absolute",
    right: 19,
    top: 27,
    width: 31,
    height: 31,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: "#DDE2E8",
    alignItems: "center",
    justifyContent: "center",
  },
  radioSelected: {
    borderColor: BLUE,
  },
  radioInner: {
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: BLUE,
  },
  /* MESSAGES */
  error: {
    color: "#E94B4B",
    textAlign: "center",
    marginTop: 14,
    fontSize: 13,
  },
  notice: {
    color: MUTED,
    textAlign: "center",
    marginTop: 10,
    fontSize: 13,
    fontStyle: "italic",
  },
  /* CTA */
  bottomArea: {
    marginTop: 22,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: "#E9EBEF",
  },
  mainCTA: {
    height: 68,
    borderRadius: 36,
    backgroundColor: BLUE,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    paddingHorizontal: 20,
    gap: 10,
  },
  ctaDisabled: {
    opacity: 0.7,
  },
  mainCTAText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  ctaArrow: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "500",
  },
  restoreText: {
    textAlign: "center",
    color: TEXT,
    fontSize: 17,
    textDecorationLine: "underline",
    marginTop: 22,
  },
  freeVersionText: {
    textAlign: "center",
    color: MUTED,
    fontSize: 15,
    textDecorationLine: "underline",
    marginTop: 28,
  },
  legalText: {
    textAlign: "center",
    color: MUTED,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 23,
    paddingHorizontal: 10,
  },
  linkText: {
    color: BLUE,
    textDecorationLine: "underline",
  },
  bottomSpacing: {
    height: 30,
  },
});
