import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { analytics } from "@/src/lib/analytics";
import { getOrCreateDeviceId } from "@/src/lib/device";
import {
  checkIAPAvailable,
  PRODUCT_IDS,
  purchaseTier,
  finishPurchase,
  type TierKey,
} from "@/src/lib/iap";

type Plan = {
  tier: TierKey;
  label: string;
  amount_minor: number;
  amount_display: string;
  billing: string;
  badge?: string;
};

const BENEFITS = [
  { icon: "remove-circle" as const, title: "No Ads, No Distractions", body: "Enjoy a seamless, ad-free experience." },
  { icon: "infinite" as const, title: "Unlimited Blocking", body: "Block any app or website, and create unlimited profiles." },
  { icon: "shield" as const, title: "Unbreakable Strict Mode", body: "Access all deactivation methods without limits." },
  { icon: "funnel" as const, title: "Advanced Content Filtering", body: "Block reels, adult content, and more." },
  { icon: "globe" as const, title: "Integrated Safe Browser", body: "Browse safely with URL-level filtering." },
  { icon: "chatbubbles" as const, title: "Priority Support", body: "Skip the queue — we respond in hours, not days." },
];

// Reordered so Annual sits in the middle as the recommended pick.
const TIER_ORDER: TierKey[] = ["monthly", "annual", "lifetime"];

export default function PremiumScreen() {
  const router = useRouter();
  const [currency, setCurrency] = useState<"usd" | "inr">("inr");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [selected, setSelected] = useState<TierKey>("annual");
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [iapReason, setIapReason] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const p = await api.pricing(currency);
        // Ensure the 3 tiers are always in [monthly, annual, lifetime] order,
        // regardless of backend order.
        const byTier = new Map(p.plans.map((pl: Plan) => [pl.tier, pl]));
        const ordered = TIER_ORDER
          .map((t) => byTier.get(t))
          .filter(Boolean) as Plan[];
        setPlans(ordered);
      } catch {
        setErrorMsg("Couldn't load pricing.");
      } finally {
        setLoading(false);
      }
    })();
  }, [currency]);

  useEffect(() => {
    (async () => {
      const av = await checkIAPAvailable();
      if (!av.available) setIapReason(av.reason);
    })();
  }, []);

  const buy = async () => {
    setBuying(true);
    setErrorMsg(null);
    try {
      const deviceId = await getOrCreateDeviceId();
      const result = await purchaseTier(selected);
      if (!result.ok) {
        setErrorMsg(result.error || "Purchase failed");
        return;
      }
      const verify = await api.googlePlayVerify({
        device_id: deviceId,
        product_id: result.productId!,
        purchase_token: result.purchaseToken!,
        is_subscription: !!result.isSubscription,
        receipt_dump: result.raw,
        original_json: result.originalJson,
        signature: result.signature,
      });
      await finishPurchase(result.raw);
      analytics.logEvent("premium_purchase_verified", {
        tier: selected,
        verified: !!verify.verified,
        signature_verified: !!verify.signature_verified,
      });
      Alert.alert(
        "Welcome to IronLock Pro",
        verify.verified
          ? "Your premium is active. Stay disciplined."
          : "Purchase recorded. (Server will verify it shortly.)",
      );
      router.replace("/(tabs)");
    } catch (e: any) {
      const msg = e?.message || "Could not complete purchase.";
      setErrorMsg(msg);
      Alert.alert("Purchase Failed", msg);
    } finally {
      setBuying(false);
    }
  };

  const selectedPlan = plans.find((p) => p.tier === selected);

  if (loading) {
    return (
      <SafeAreaView style={styles.root}>
        <ActivityIndicator color={colors.brand} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        {/* ---------- Header ---------- */}
        <View style={styles.header}>
          <Pressable hitSlop={16} onPress={() => router.back()} testID="premium-back">
            <Ionicons name="close" size={26} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable hitSlop={16} onPress={() => router.push("/premium-restore" as any)}>
            <Text style={styles.restoreLink}>Restore</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {/* ---------- Hero ---------- */}
          <View style={styles.iconWrap}>
            <Ionicons name="trophy" size={40} color={colors.gold} />
          </View>
          <Text style={styles.title}>Take Control of Your Screen Time with IronLock!</Text>

          {iapReason && (
            <View style={styles.previewNote} testID="iap-preview-note">
              <Ionicons name="information-circle" size={14} color={colors.brand} />
              <Text style={styles.previewNoteText}>
                Google Play Billing activates only in the production Android build.
              </Text>
            </View>
          )}

          {/* ---------- Benefits ---------- */}
          <View style={{ marginTop: space.lg }}>
            {BENEFITS.map((b) => (
              <View key={b.title} style={styles.benefitRow}>
                <View style={styles.check}>
                  <Ionicons name="checkmark" size={16} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.benefitTitle}>{b.title}</Text>
                  <Text style={styles.benefitBody}>{b.body}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* ---------- Currency toggle ---------- */}
          <View style={styles.currencyRow}>
            {(["inr", "usd"] as const).map((c) => (
              <Pressable
                key={c}
                onPress={() => setCurrency(c)}
                style={[styles.currencyBtn, currency === c && styles.currencyBtnActive]}
                testID={`currency-${c}`}
              >
                <Text style={[styles.currencyText, currency === c && styles.currencyTextActive]}>
                  {c === "usd" ? "$ USD" : "₹ INR"}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* ---------- 3 tier plan picker ---------- */}
          <View style={styles.planRow}>
            {plans.map((p) => {
              const isSel = selected === p.tier;
              return (
                <Pressable
                  key={p.tier}
                  onPress={() => setSelected(p.tier)}
                  style={[styles.planCard, isSel && styles.planCardActive]}
                  testID={`premium-plan-${p.tier}`}
                >
                  {p.badge && (
                    <View style={styles.planBadge}>
                      <Text style={styles.planBadgeText}>{p.badge.toUpperCase()}</Text>
                    </View>
                  )}
                  <Text style={[styles.planTitle, isSel && { color: colors.brand }]}>
                    {p.tier.toUpperCase()}
                  </Text>
                  <Text style={styles.planPrice}>{p.amount_display}</Text>
                  <Text style={styles.planBilling}>{p.billing}</Text>
                  <Text style={styles.planSku}>SKU · {PRODUCT_IDS[p.tier]}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.priceHint}>
            Final price shown by Play Store may differ by region — Play handles tax & currency.
          </Text>
        </ScrollView>

        {/* ---------- Bottom action ---------- */}
        <View style={styles.footer}>
          {errorMsg && (
            <View style={styles.errorBox} testID="checkout-error">
              <Ionicons name="alert-circle" size={14} color={colors.nuclear} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}
          <Pressable
            style={[styles.buyBtn, buying && { opacity: 0.5 }]}
            onPress={buy}
            disabled={buying}
            testID="purchase-premium-button"
          >
            {buying ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="logo-google-playstore" size={16} color="#fff" />
                <Text style={styles.buyBtnText}>
                  {`Continue with ${selectedPlan?.amount_display || ""}`}
                </Text>
              </>
            )}
          </Pressable>
          <Text style={styles.fineprint}>
            {selected === "lifetime"
              ? "One-time payment via Google Play. Yours forever."
              : "Auto-renews via Google Play. Cancel anytime in Play Store."}
          </Text>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F1EEFB" }, // lavender bg to match onboarding paywall
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  restoreLink: { color: colors.textSecondary, fontWeight: "700", fontSize: 13 },
  scroll: { paddingHorizontal: space.lg, paddingBottom: space.xl },

  iconWrap: {
    alignSelf: "center",
    width: 72,
    height: 72,
    borderRadius: 18,
    backgroundColor: "rgba(212,160,23,0.15)",
    alignItems: "center",
    justifyContent: "center",
    marginTop: space.sm,
    marginBottom: space.md,
  },
  title: {
    ...typography.h2,
    color: colors.gold,
    textAlign: "center",
    fontSize: 22,
    marginBottom: space.md,
  },

  previewNote: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.md,
    marginBottom: space.md,
  },
  previewNoteText: { color: colors.textSecondary, flex: 1, fontSize: 11, lineHeight: 16 },

  benefitRow: {
    flexDirection: "row",
    gap: 12,
    marginBottom: space.md,
    alignItems: "flex-start",
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.safe,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  benefitTitle: { color: colors.textPrimary, fontWeight: "800", fontSize: 15 },
  benefitBody: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },

  currencyRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: space.lg,
    justifyContent: "center",
  },
  currencyBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#fff",
    borderRadius: radii.pill,
  },
  currencyBtnActive: { borderColor: colors.brand, backgroundColor: colors.brandDim },
  currencyText: { color: colors.textSecondary, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  currencyTextActive: { color: colors.brand },

  planRow: {
    flexDirection: "row",
    gap: space.sm,
    marginTop: space.md,
  },
  planCard: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: radii.lg,
    padding: space.md,
    borderWidth: 2,
    borderColor: "transparent",
    alignItems: "center",
    minHeight: 130,
    position: "relative",
  },
  planCardActive: { borderColor: colors.brand },
  planBadge: {
    position: "absolute",
    top: -10,
    backgroundColor: colors.brand,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  planBadgeText: { color: "#fff", fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  planTitle: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginBottom: 4,
    marginTop: 4,
  },
  planPrice: { color: colors.textPrimary, fontSize: 22, fontWeight: "800" },
  planBilling: {
    color: colors.textTertiary,
    fontSize: 10,
    textAlign: "center",
    marginTop: 4,
  },
  planSku: {
    color: colors.textTertiary,
    fontSize: 8,
    fontFamily: typography.mono,
    marginTop: 8,
  },

  priceHint: {
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: space.md,
    fontSize: 10,
    fontStyle: "italic",
  },

  footer: {
    padding: space.lg,
    paddingBottom: space.lg,
    backgroundColor: "#F1EEFB",
    borderTopWidth: 1,
    borderTopColor: "rgba(0,0,0,0.05)",
  },
  buyBtn: {
    backgroundColor: colors.brand,
    height: 56,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    borderRadius: radii.pill,
  },
  buyBtnText: {
    color: "#fff",
    fontWeight: "800",
    letterSpacing: 0.5,
    fontSize: 15,
  },
  fineprint: {
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: 10,
    fontSize: 11,
  },

  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.nuclearDim,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.4)",
    padding: 10,
    marginBottom: 12,
    borderRadius: radii.md,
  },
  errorText: { color: colors.nuclear, fontSize: 11, flex: 1, lineHeight: 16 },
});
