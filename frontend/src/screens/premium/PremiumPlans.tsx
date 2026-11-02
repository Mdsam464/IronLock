import { Alert, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Body, CheckLine, P, u, type IconName } from "./premium-ui";
import type { PremiumOnboardingModel } from "./usePremiumOnboarding";

export function ChoosePlanPremium({ model: m }: { model: PremiumOnboardingModel }) {
  const annual = m.plans.find(p => p.tier === "annual"), monthly = m.plans.find(p => p.tier === "monthly");
  const savings = annual && monthly && monthly.amount > 0 ? Math.max(0, Math.round((1 - annual.amount / (monthly.amount * 12)) * 100)) : 0;
  const trialAvail = m.status?.trial_available !== false;
  return <><View style={s.tabs} accessibilityRole="tablist">
    {(["monthly", "annual"] as const).map(tier => <Pressable key={tier} testID={`premium-tab-${tier}`} accessibilityRole="tab" aria-selected={m.selected === tier} accessibilityState={{ selected: m.selected === tier, disabled: m.busy }} disabled={m.busy} onPress={() => m.select(tier)} style={[s.tab, m.selected === tier && s.tabActive]}><Text testID={`premium-tab-${tier}-label`} style={[s.tabLabel, m.selected === tier && s.tabLabelActive]}>{tier === "annual" ? `Annual${savings ? `\nSave ${savings}%` : ""}` : "Monthly"}</Text></Pressable>)}
  </View><View style={u.stack}>
    {(["annual", "monthly"] as const).map(tier => {
      const plan = m.plans.find(p => p.tier === tier);
      return <Pressable key={tier} testID={`premium-plan-${tier}`} accessibilityRole="radio" aria-checked={m.selected === tier} accessibilityLabel={`${tier}: ${plan?.price || "price unavailable"} per ${plan?.period || tier}. Optional after your no-card trial.`} accessibilityState={{ checked: m.selected === tier, disabled: m.busy }} disabled={m.busy} onPress={() => m.select(tier)} style={({ pressed }) => [s.plan, m.selected === tier && s.planSelected, pressed && s.pressed]}>
        {tier === "annual" && savings > 0 && <View style={s.badge}><Text testID="premium-annual-badge" style={s.badgeText}>Best value</Text></View>}
        <Ionicons name="ribbon" color="#F7B711" size={29} /><View style={u.flex}><Text testID={`premium-plan-${tier}-title`} style={u.cardTitle}>{tier === "annual" ? "Annual" : "Monthly"}</Text>
          <View testID={`premium-plan-${tier}-terms`}>{trialAvail && <CheckLine id={`premium-plan-${tier}-trial`} text="7-day no-card trial" />}<CheckLine id={`premium-plan-${tier}-price`} text={plan ? `${plan.price}/${plan.period}${trialAvail ? " optional" : ""}` : "Price unavailable"} /><CheckLine id={`premium-plan-${tier}-billing`} text={trialAvail ? "No automatic charge" : "Cancel anytime in Google Play"} /></View>
        </View><Ionicons name={m.selected === tier ? "checkmark-circle" : "chevron-forward"} size={23} color={m.selected === tier ? P.blue : P.secondary} />
      </Pressable>;
    })}
  </View><View testID="premium-plan-disclosures" style={s.disclosures}>{(trialAvail ? ["No card. No automatic renewal.", "Full Premium access during trial.", "Android protection requires permissions."] : ["Auto-renews until cancelled.", "Full Premium access immediately.", "Android protection requires permissions."]).map((text, i) => <CheckLine key={text} id={`premium-plan-disclosure-${i}`} text={text} />)}</View>
  <SmartPlans model={m} /></>;
}

function SmartPlans({ model: m }: { model: PremiumOnboardingModel }) {
  const smart = m.plans.filter(p => p.smart);
  if (!smart.length) return null;
  const confirmBuy = (tier: "trader_pro" | "trader_pro_monthly", price: string, period: string) => {
    const body = `You'll be charged ${price}/${period} via Google Play (no free trial). Cancel anytime in Google Play.`;
    if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`Get Trader Pro\n\n${body}`)) m.buy(tier); return; }
    Alert.alert("Get Trader Pro", body, [{ text: "Cancel", style: "cancel" }, { text: "Continue", onPress: () => m.buy(tier) }]);
  };
  return <View style={s.smartWrap}>
    <View style={s.smartHead}><Ionicons name="flash" color={P.blue} size={18} /><Text testID="premium-smart-title" style={u.cardTitle}>Trader Pro · Smart Features</Text></View>
    <Body id="premium-smart-desc">Connect your broker and auto-cancel tilt trades with the circuit breaker. Billed as a subscription — no trial.</Body>
    <View style={[u.stack, { marginTop: 14 }]}>
      {smart.map(plan => {
        const t = plan.tier as "trader_pro" | "trader_pro_monthly";
        const annual = t === "trader_pro";
        return <Pressable key={t} testID={`premium-smart-${t}`} accessibilityRole="button" accessibilityLabel={`Trader Pro ${annual ? "annual" : "monthly"}: ${plan.price} per ${plan.period}`} disabled={m.busy} onPress={() => confirmBuy(t, plan.price, plan.period)} style={({ pressed }) => [s.plan, s.smartPlan, pressed && s.pressed]}>
          {annual && <View style={s.badge}><Text style={s.badgeText}>Best value</Text></View>}
          <Ionicons name="flash" color={P.blue} size={27} /><View style={u.flex}><Text testID={`premium-smart-${t}-title`} style={u.cardTitle}>{annual ? "Annual" : "Monthly"}</Text>
            <View><CheckLine id={`premium-smart-${t}-price`} text={`${plan.price}/${plan.period}`} /><CheckLine id={`premium-smart-${t}-feat`} text="Broker circuit breaker + kill switch" /><CheckLine id={`premium-smart-${t}-cancel`} text="Cancel anytime in Google Play" /></View>
          </View><Ionicons name="chevron-forward" size={23} color={P.blue} />
        </Pressable>;
      })}
    </View>
  </View>;
}
const FEATURES: { label: string; free: string; icon: IconName }[] = [
  { label: "Apps & websites", free: "Soft lock", icon: "shield-checkmark" }, { label: "Trading limits", free: "Included", icon: "bar-chart" },
  { label: "Custom schedules", free: "Included", icon: "calendar" }, { label: "Nuclear Lock", free: "Limited", icon: "lock-closed" },
  { label: "Longer locks", free: "Ad credits", icon: "timer" }, { label: "Ad-free focus", free: "With ads", icon: "layers" },
  { label: "Usage insights", free: "Included", icon: "analytics" }, { label: "Focus ledger", free: "Included", icon: "list-circle" },
];
export function ComparePremium() {
  return <><View testID="premium-comparison-table" style={s.table}>
    <View style={s.tableRow}><View style={s.featureCell} /><Text testID="premium-comparison-free-header" style={s.columnTitle}>Free</Text><Text testID="premium-comparison-paid-header" style={[s.columnTitle, s.premiumHeader]}>Premium</Text></View>
    {FEATURES.map((feature, i) => <View key={feature.label} style={s.tableRow}><View style={s.featureCell}><Ionicons name={feature.icon} color={P.blue} size={19} /><Text testID={`premium-comparison-feature-${i}`} style={s.featureText}>{feature.label}</Text></View><Text testID={`premium-comparison-free-${i}`} style={s.freeText}>{feature.free}</Text><View style={s.premiumCell}><Ionicons testID={`premium-comparison-included-${i}`} accessibilityLabel={`${feature.label} included in Premium`} name="checkmark" size={23} color={P.blue} /></View></View>)}
  </View><View style={s.compareNote}><Body id="premium-comparison-note">Premium includes longer locks and ad-free focus. Your saved trading rules stay yours on either plan.</Body></View></>;
}
const s = StyleSheet.create({
  tabs: { backgroundColor: "#EAF0F7", borderRadius: 26, flexDirection: "row", marginBottom: 24, padding: 3 }, tab: { flex: 1, minHeight: 48, justifyContent: "center", alignItems: "center", borderRadius: 24 }, tabActive: { backgroundColor: "#0782FF" }, tabLabel: { color: P.secondary, fontSize: 14, lineHeight: 18, textAlign: "center" }, tabLabelActive: { color: P.white, fontWeight: "600" },
  plan: { borderWidth: 1.5, borderColor: P.border, borderRadius: 19, padding: 17, backgroundColor: P.white, flexDirection: "row", alignItems: "flex-start", gap: 10 }, planSelected: { borderColor: P.blue, backgroundColor: "#F9FDFF" },
  badge: { position: "absolute", top: -10, right: 15, borderRadius: 10, backgroundColor: P.blue, paddingHorizontal: 10, paddingVertical: 4 }, badgeText: { color: P.white, fontSize: 11, fontWeight: "600" },
  disclosures: { padding: 12, marginTop: 12 }, pressed: { opacity: 0.75 },
  smartWrap: { marginTop: 22, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: P.border, paddingTop: 20 },
  smartHead: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 8 },
  smartPlan: { borderColor: P.blue + "55", backgroundColor: "#F9FDFF" },
  table: { borderWidth: 1, borderColor: P.border, borderRadius: 15, overflow: "hidden", backgroundColor: P.white }, tableRow: { flexDirection: "row", alignItems: "stretch", minHeight: 53, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: P.border },
  featureCell: { width: "52%", paddingHorizontal: 8, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 6 }, featureText: { flex: 1, fontSize: 13, lineHeight: 18, color: P.ink },
  columnTitle: { width: "24%", textAlign: "center", paddingVertical: 16, fontSize: 12, fontWeight: "700", color: P.ink }, premiumHeader: { color: P.blue, backgroundColor: "#DFF0FF" },
  freeText: { width: "24%", textAlign: "center", verticalAlign: "middle", alignSelf: "center", paddingHorizontal: 3, paddingVertical: 12, color: P.secondary, fontSize: 12, lineHeight: 17 }, premiumCell: { width: "24%", backgroundColor: "#EFF8FF", alignItems: "center", justifyContent: "center" }, compareNote: { marginTop: 16 },
});