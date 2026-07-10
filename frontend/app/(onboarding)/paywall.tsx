// Screen 13 — Paywall (3 tiers, keeping IronLock's existing PRICING)
import { useState } from "react";
import { View, Text, Pressable, StyleSheet, Alert } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";

const BENEFITS = [
  { icon: "remove-circle", title: "No Ads, No Distractions", body: "Enjoy a seamless, ad-free experience." },
  { icon: "infinite", title: "Unlimited Blocking", body: "Block any app or website, and create unlimited profiles." },
  { icon: "shield", title: "Unbreakable Strict Mode", body: "Access all deactivation methods without limits." },
  { icon: "funnel", title: "Advanced Content Filtering", body: "Block reels, adult content, and more." },
];

type Tier = "monthly" | "annual" | "lifetime";
interface Plan { id: Tier; title: string; price: string; sub: string; badge?: string; }
const PLANS: Plan[] = [
  { id: "monthly", title: "Monthly", price: "₹99", sub: "per month, cancel anytime" },
  { id: "annual", title: "Annual", price: "₹599", sub: "~₹50/month, 50% off", badge: "BEST VALUE" },
  { id: "lifetime", title: "Lifetime", price: "₹9,999", sub: "one-time, forever" },
];

const REVIEWS = [
  { name: "Katerina K.", text: "There are many similar apps but this is the best! True to it's name, it can be life changing when you realize how much you were losing." },
  { name: "Rahul S.", text: "It genuinely helped me improve my screen time. I've dropped 2 levels of screen time in just a week." },
];

export default function Paywall() {
  const router = useRouter();
  const [tier, setTier] = useState<Tier>("annual");

  const startTrial = () => {
    // In production this would open Google Play billing via expo-iap.
    // For now, we advance to the permissions screen — real IAP will be plumbed by
    // the existing premium.tsx logic that already integrates expo-iap.
    Alert.alert(
      "Free Trial Started",
      "Your 5-day free trial has begun. You can cancel anytime in Google Play.",
      [{ text: "Continue", onPress: () => router.push("/(onboarding)/permissions") }]
    );
  };

  return (
    <OnboardingShell step={13} totalSteps={13} bg={"#F1EEFB"} scroll={true}
      primaryLabel="Start Free Trial" onPrimary={startTrial}
      showSkip onSkip={() => router.push("/(onboarding)/permissions")}>
      <View style={styles.iconWrap}>
        <Ionicons name="trophy" size={40} color={colors.gold} />
      </View>
      <Text style={styles.title}>Take Control of Your Screen Time with IronLock!</Text>

      <View style={{ marginTop: space.lg }}>
        {BENEFITS.map((b) => (
          <View key={b.title} style={styles.benefitRow}>
            <View style={styles.check}><Ionicons name="checkmark" size={16} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.benefitTitle}>{b.title}</Text>
              <Text style={styles.benefitBody}>{b.body}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* Plan picker */}
      <View style={styles.planRow}>
        {PLANS.map((p) => {
          const on = tier === p.id;
          return (
            <Pressable key={p.id} onPress={() => setTier(p.id)} style={[styles.plan, on && styles.planActive]}>
              {p.badge && (
                <View style={styles.planBadge}><Text style={styles.planBadgeText}>{p.badge}</Text></View>
              )}
              <Text style={[styles.planTitle, on && { color: colors.brand }]}>{p.title}</Text>
              <Text style={styles.planPrice}>{p.price}</Text>
              <Text style={styles.planSub}>{p.sub}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Reviews */}
      <Text style={styles.reviewsHeader}>What Our Users Have to Say</Text>
      <View style={{ flexDirection: "row", gap: space.md, marginTop: space.md }}>
        {REVIEWS.map((r) => (
          <View key={r.name} style={styles.reviewCard}>
            <View style={{ flexDirection: "row", gap: 2, marginBottom: 6 }}>
              {[0,1,2,3,4].map((i) => (
                <Ionicons key={i} name="star" size={14} color={colors.gold} />
              ))}
            </View>
            <Text style={styles.reviewName}>{r.name}</Text>
            <Text style={styles.reviewText} numberOfLines={5}>{r.text}</Text>
          </View>
        ))}
      </View>

      <View style={styles.noPay}>
        <Ionicons name="checkmark-circle" size={18} color={colors.safe} />
        <Text style={styles.noPayText}>No Payment Due Now</Text>
      </View>
      <Text style={styles.trialFine}>5-day free trial, then {PLANS.find(p => p.id === tier)?.price} {tier === "monthly" ? "/month" : tier === "annual" ? "/year" : " one-time"}</Text>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  iconWrap: { alignSelf: "center", width: 64, height: 64, borderRadius: 16, backgroundColor: "rgba(212,160,23,0.15)", alignItems: "center", justifyContent: "center", marginTop: space.md, marginBottom: space.md },
  title: { ...typography.h2, color: colors.gold, textAlign: "center", fontSize: 22 },
  benefitRow: { flexDirection: "row", gap: 12, marginBottom: space.md, alignItems: "flex-start" },
  check: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.safe, alignItems: "center", justifyContent: "center", marginTop: 2 },
  benefitTitle: { color: colors.textPrimary, fontWeight: "800", fontSize: 15 },
  benefitBody: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  planRow: { flexDirection: "row", gap: space.sm, marginTop: space.lg },
  plan: { flex: 1, backgroundColor: "#fff", borderRadius: radii.lg, padding: space.md, borderWidth: 2, borderColor: "transparent", alignItems: "center", minHeight: 110, position: "relative" },
  planActive: { borderColor: colors.brand },
  planBadge: { position: "absolute", top: -10, backgroundColor: colors.brand, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  planBadgeText: { color: "#fff", fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  planTitle: { color: colors.textSecondary, fontSize: 12, fontWeight: "700", marginBottom: 4, marginTop: 4 },
  planPrice: { color: colors.textPrimary, fontSize: 20, fontWeight: "800" },
  planSub: { color: colors.textTertiary, fontSize: 10, textAlign: "center", marginTop: 4 },
  reviewsHeader: { color: colors.gold, fontWeight: "800", fontSize: 18, textAlign: "center", marginTop: space.xl },
  reviewCard: { flex: 1, backgroundColor: "#fff", borderRadius: radii.lg, padding: space.md },
  reviewName: { fontWeight: "800", color: colors.textPrimary, marginBottom: 4, fontSize: 13 },
  reviewText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  noPay: { flexDirection: "row", gap: 6, justifyContent: "center", alignItems: "center", marginTop: space.xl },
  noPayText: { color: colors.safe, fontWeight: "700" },
  trialFine: { color: colors.textSecondary, textAlign: "center", fontSize: 12, marginTop: 4 },
});
