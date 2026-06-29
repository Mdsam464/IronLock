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

const FEATURES = [
  "Unlimited Nuclear lock duration",
  "Custom app blocklist (any package)",
  "Server-synced anti-cheat timer",
  "Integrated Safe Browser with filtering",
  "Whitelist 3 essential apps",
  "AI-generated calming quotes",
  "Cross-device restore via email",
  "Priority support",
];

export default function PremiumScreen() {
  const router = useRouter();
  const [currency, setCurrency] = useState<"usd" | "inr">("usd");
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
        setPlans(p.plans);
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
      // Verify on backend → grants premium
      const verify = await api.googlePlayVerify({
        device_id: deviceId,
        product_id: result.productId!,
        purchase_token: result.purchaseToken!,
        is_subscription: !!result.isSubscription,
        receipt_dump: result.raw,
      });
      // acknowledge the purchase
      await finishPurchase(result.raw);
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
        <View style={styles.header}>
          <Pressable hitSlop={16} onPress={() => router.back()} testID="premium-back">
            <Ionicons name="close" size={26} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>IRONLOCK PRO</Text>
          <View style={{ width: 26 }} />
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.heroBlock}>
            <View style={styles.diamondMark}>
              <Ionicons name="diamond" size={28} color={colors.brand} />
            </View>
            <Text style={styles.heroTitle}>Lock harder. Win bigger.</Text>
            <Text style={styles.heroSub}>
              Remove every limit. Lock with intent. Reclaim your time.
            </Text>
          </View>

          {iapReason && (
            <View style={styles.previewNote} testID="iap-preview-note">
              <Ionicons name="information-circle" size={14} color={colors.brand} />
              <Text style={styles.previewNoteText}>
                Google Play Billing activates only in the production Android build.
                Tap upgrade in the published app to complete purchase.
              </Text>
            </View>
          )}

          {/* Currency toggle */}
          <View style={styles.currencyRow}>
            {(["usd", "inr"] as const).map((c) => (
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
          <Text style={styles.priceHint}>
            Final price shown by Play Store may differ by region — Play handles tax & currency.
          </Text>

          {/* Plans */}
          {plans.map((p) => {
            const isSel = selected === p.tier;
            return (
              <Pressable
                key={p.tier}
                style={[styles.planCard, isSel && styles.planCardActive]}
                onPress={() => setSelected(p.tier)}
                testID={`premium-plan-${p.tier}`}
              >
                <View style={styles.planLeft}>
                  <View style={[styles.radio, isSel && styles.radioOn]}>
                    {isSel && <View style={styles.radioDot} />}
                  </View>
                  <View>
                    <Text style={styles.planLabel}>{p.label}</Text>
                    <Text style={styles.planBilling}>{p.billing}</Text>
                    <Text style={styles.productSku}>SKU · {PRODUCT_IDS[p.tier]}</Text>
                  </View>
                </View>
                <View style={styles.planRight}>
                  {p.badge && (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{p.badge}</Text>
                    </View>
                  )}
                  <Text style={styles.planPrice}>{p.amount_display}</Text>
                </View>
              </Pressable>
            );
          })}

          {/* Features */}
          <View style={styles.featuresBox}>
            <Text style={styles.featuresLabel}>WHAT YOU UNLOCK</Text>
            {FEATURES.map((f) => (
              <View key={f} style={styles.featureRow}>
                <Ionicons name="checkmark" size={16} color={colors.brand} />
                <Text style={styles.featureText}>{f}</Text>
              </View>
            ))}
          </View>
        </ScrollView>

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
            <Ionicons name="logo-google-playstore" size={16} color={colors.bg} />
            <Text style={styles.buyBtnText}>
              {buying ? "OPENING PLAY STORE…" : `START ${selectedPlan?.amount_display || ""}`.trim()}
            </Text>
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
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { ...typography.label, color: colors.textPrimary, letterSpacing: 3 },
  scroll: { padding: space.lg, paddingBottom: space.xl },
  heroBlock: { alignItems: "center", marginBottom: space.lg },
  diamondMark: {
    width: 64,
    height: 64,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.md,
    borderRadius: 4,
  },
  heroTitle: { color: colors.textPrimary, fontSize: 26, fontWeight: "800", letterSpacing: -0.5 },
  heroSub: { color: colors.textSecondary, fontSize: 14, marginTop: 8, textAlign: "center", maxWidth: 300 },
  previewNote: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.md,
  },
  previewNoteText: { color: colors.textSecondary, flex: 1, fontSize: 11, lineHeight: 16 },
  currencyRow: { flexDirection: "row", gap: 8, marginBottom: 8, justifyContent: "center" },
  currencyBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
  },
  currencyBtnActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  currencyText: { color: colors.textSecondary, fontSize: 12, fontWeight: "700", letterSpacing: 1.5 },
  currencyTextActive: { color: colors.brand },
  priceHint: { ...typography.caption, color: colors.textTertiary, textAlign: "center", marginBottom: space.md, fontSize: 10 },
  planCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.sm,
  },
  planCardActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  planLeft: { flexDirection: "row", alignItems: "center", gap: space.md, flex: 1 },
  planRight: { alignItems: "flex-end", gap: 6 },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.textTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: colors.brand },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand },
  planLabel: { color: colors.textPrimary, fontWeight: "800", fontSize: 15, letterSpacing: 0.5 },
  planBilling: { color: colors.textSecondary, fontSize: 11, marginTop: 4 },
  productSku: { color: colors.textTertiary, fontSize: 9, fontFamily: "monospace", marginTop: 4 },
  planPrice: { color: colors.textPrimary, fontWeight: "800", fontSize: 18, fontFamily: "monospace" },
  badge: {
    backgroundColor: colors.brand,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
  },
  badgeText: { color: colors.bg, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  featuresBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
    marginTop: space.md,
  },
  featuresLabel: { ...typography.label, color: colors.brand, marginBottom: space.md },
  featureRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  featureText: { color: colors.textPrimary, fontSize: 13, flex: 1 },
  footer: {
    padding: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  buyBtn: {
    backgroundColor: colors.brand,
    paddingVertical: 18,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    borderRadius: radii.sm,
  },
  buyBtnText: { color: colors.bg, fontWeight: "800", letterSpacing: 1.5, fontSize: 14 },
  fineprint: { ...typography.caption, color: colors.textTertiary, textAlign: "center", marginTop: 10, fontSize: 11 },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.nuclearDim,
    borderWidth: 1,
    borderColor: "rgba(255,51,51,0.4)",
    padding: 10,
    marginBottom: 12,
    borderRadius: radii.sm,
  },
  errorText: { color: colors.nuclear, fontSize: 11, flex: 1, lineHeight: 16 },
});
