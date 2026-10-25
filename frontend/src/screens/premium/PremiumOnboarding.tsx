import { useCallback, useState } from "react";
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import type { Setup } from "@/src/lib/setup-model";
import { C, Note, Sheet, TextAction } from "../onboarding/ui";
import { PremiumArtwork } from "./PremiumArtwork";
import { FAQS, PremiumLiveFields } from "./PremiumLiveFields";
import { formatTrialDate, usePremiumOnboarding } from "./usePremiumOnboarding";

export default function PremiumOnboarding({ setup, onBack, onDone }: { setup: Setup; onBack: () => void; onDone: () => void }) {
  const m = usePremiumOnboarding(setup, onDone);
  const router = useRouter();
  const [faq, setFaq] = useState<number | null>(null);
  const back = () => { if (!m.busy) { if (m.page === 1) onBack(); else m.go(m.page - 1); } };
  useFocusEffect(useCallback(() => { const sub = BackHandler.addEventListener("hardwareBackPress", () => { back(); return true; }); return () => sub.remove(); }, [back]));
  const plan = m.plans.find(p => p.tier === m.selected);
  const active = !!m.status?.active;
  const lastAction = active ? "Continue with Premium" : m.status?.trial_consumed ? "View subscription plans" : "Start 7-day Free Trial";
  const checkout = () => router.push({ pathname: "/paywall", params: { context: "onboarding", plan: m.selected } });
  const next = m.page === 10 ? m.skip : m.page === 9 ? m.status?.trial_consumed ? checkout : m.activate : () => m.go(m.page + 1);
  const label = m.page === 10 ? "Start Using IronLock" : m.page === 9 ? lastAction : m.page === 1 ? "Start 7-day Free Trial" : m.page === 5 ? "View Plans" : "Continue";
  return <SafeAreaView testID="premium-onboarding" style={[s.safe, m.page === 1 && s.dark]} edges={["top", "bottom"]}>
    <StatusBar style={m.page === 1 ? "light" : "dark"} />
    <View style={s.top}>{m.page === 1 && <Pressable testID="premium-back-to-review" accessibilityRole="button" accessibilityLabel="Back to Review your setup" disabled={m.busy} onPress={onBack} style={s.back}><Ionicons name="arrow-back" size={19} color={C.white} /></Pressable>}<Text testID="premium-onboarding-stage" style={[s.stage, m.page === 1 && s.light]}>07 · PREMIUM</Text><Text testID="premium-onboarding-page" style={[s.stage, m.page === 1 && s.light]}>{m.page} / 10</Text></View>
    {!m.ready ? <ActivityIndicator testID="premium-loading" color={C.blue} style={s.loading} /> : <ScrollView key={m.page} testID="premium-scroll" contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
      <PremiumArtwork key={m.page} page={m.page} busy={m.busy} back={back} skip={m.skip} next={next} ctaLabel={label} replaceCta={m.page === 6 || m.page === 7 || m.page === 9}>
        {art => <PremiumLiveFields art={art} model={m} faq={setFaq} />}
      </PremiumArtwork>
      {[4, 6, 9, 10].includes(m.page) && <View style={s.terms} testID="premium-billing-summary">
        <Text testID="premium-trial-end-date" style={s.termTitle}>{active && m.status?.is_trial ? `Trial ends ${formatTrialDate(m.status.trial_ends_at)}` : active ? "Your existing Premium access is unchanged" : `If started now, trial ends ${formatTrialDate(m.estimatedEnd)}`}</Text>
        <Text testID="premium-billing-date" style={s.term}>{active && !m.status?.is_trial ? m.status?.tier === "lifetime" ? "Lifetime purchase · no renewal" : `Current access ends ${formatTrialDate(m.status?.current_period_end)}. See Google Play for billing details.` : "Billing date: none — this trial does not auto-renew."}</Text>
        {plan && <Text testID="premium-renewal-price" style={s.term}>{`Optional subscription: ${plan.price}/${plan.period}. ${plan.live ? "Current Google Play price." : "Reference price; Google Play confirms the final price."}`}</Text>}
      </View>}
      {[5, 10].includes(m.page) && <Text testID="premium-reminder-status" style={s.reminder}>{m.reminder}</Text>}
      {m.page === 5 && <Text testID="premium-notification-example-label" style={s.reminder}>Notification artwork is an example, not a sent notification.</Text>}
      {!!m.error && <View style={s.error}><Note testID="premium-error" danger>{m.error}</Note><TextAction testID="premium-retry" title="Retry status and prices" onPress={m.retry} disabled={m.busy} /></View>}
      {m.busy && <ActivityIndicator testID="premium-busy" color={C.blue} />}
      {m.page >= 6 && m.page < 10 && <TextAction testID="premium-purchase-or-restore" title="Purchase a plan / Restore purchases" onPress={checkout} disabled={m.busy} />}
      <TextAction testID="premium-continue-free" title={active ? "Continue with current access" : "Continue free — not now"} onPress={m.skip} disabled={m.busy} />
      {m.page >= 6 && <View style={s.links}><TextAction testID="premium-privacy" title="Privacy" onPress={() => router.push("/privacy-policy")} /><TextAction testID="premium-terms" title="Terms" onPress={() => router.push("/data-deletion")} /></View>}
    </ScrollView>}
    <Sheet title={faq === null ? "Question" : FAQS[faq][0]} visible={faq !== null} onClose={() => setFaq(null)}><Text testID="premium-faq-answer" style={s.answer}>{faq === null ? "" : FAQS[faq][1]}</Text><TextAction testID="premium-faq-close" title="Got it" onPress={() => setFaq(null)} /></Sheet>
  </SafeAreaView>;
}
const s = StyleSheet.create({ safe: { flex: 1, backgroundColor: "#F3F9FF" }, dark: { backgroundColor: "#031232" }, light: { color: "#A9C9EF" }, back: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginVertical: -10, marginLeft: -10 }, top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 22, paddingVertical: 10, width: "100%", maxWidth: 416, alignSelf: "center" }, stage: { fontSize: 11, fontWeight: "700", letterSpacing: 1, color: C.muted }, scroll: { flexGrow: 1, paddingBottom: 12 }, loading: { marginTop: 60 }, terms: { marginTop: 14, marginHorizontal: 20, padding: 14, borderRadius: 16, backgroundColor: C.pale, width: "auto", maxWidth: 390, alignSelf: "center" }, termTitle: { fontSize: 13, fontWeight: "700", color: C.navy, marginBottom: 5 }, term: { fontSize: 12, color: C.text, lineHeight: 18 }, reminder: { fontSize: 12, lineHeight: 18, color: C.muted, textAlign: "center", paddingHorizontal: 28, marginTop: 12, maxWidth: 416, alignSelf: "center" }, error: { marginHorizontal: 18 }, links: { flexDirection: "row", justifyContent: "center", gap: 18 }, answer: { fontSize: 15, color: C.text, lineHeight: 23 } });