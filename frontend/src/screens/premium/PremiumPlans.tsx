import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Body, CheckLine, P, u, type IconName } from "./premium-ui";
import type { PremiumOnboardingModel } from "./usePremiumOnboarding";

export function ChoosePlanPremium({ model: m }: { model: PremiumOnboardingModel }) {
  const annual = m.plans.find(p => p.tier === "annual"), monthly = m.plans.find(p => p.tier === "monthly");
  const savings = annual && monthly && monthly.amount > 0 ? Math.max(0, Math.round((1 - annual.amount / (monthly.amount * 12)) * 100)) : 0;
  return <><View style={s.tabs} accessibilityRole="tablist">
    {(["monthly", "annual"] as const).map(tier => <Pressable key={tier} testID={`premium-tab-${tier}`} accessibilityRole="tab" aria-selected={m.selected === tier} accessibilityState={{ selected: m.selected === tier, disabled: m.busy }} disabled={m.busy} onPress={() => m.select(tier)} style={[s.tab, m.selected === tier && s.tabActive]}><Text testID={`premium-tab-${tier}-label`} style={[s.tabLabel, m.selected === tier && s.tabLabelActive]}>{tier === "annual" ? `Annual${savings ? `\nSave ${savings}%` : ""}` : "Monthly"}</Text></Pressable>)}
  </View><View style={u.stack}>
    {(["annual", "monthly"] as const).map(tier => {
      const plan = m.plans.find(p => p.tier === tier);
      return <Pressable key={tier} testID={`premium-plan-${tier}`} accessibilityRole="radio" aria-checked={m.selected === tier} accessibilityLabel={`${tier}: ${plan?.price || "price unavailable"} per ${plan?.period || tier}. Optional after your no-card trial.`} accessibilityState={{ checked: m.selected === tier, disabled: m.busy }} disabled={m.busy} onPress={() => m.select(tier)} style={({ pressed }) => [s.plan, m.selected === tier && s.planSelected, pressed && s.pressed]}>
        {tier === "annual" && savings > 0 && <View style={s.badge}><Text testID="premium-annual-badge" style={s.badgeText}>Best value</Text></View>}
        <Ionicons name="ribbon" color="#F7B711" size={29} /><View style={u.flex}><Text testID={`premium-plan-${tier}-title`} style={u.cardTitle}>{tier === "annual" ? "Annual" : "Monthly"}</Text>
          <View testID={`premium-plan-${tier}-terms`}><CheckLine id={`premium-plan-${tier}-trial`} text="7-day no-card trial" /><CheckLine id={`premium-plan-${tier}-price`} text={plan ? `${plan.price}/${plan.period} optional` : "Price unavailable"} /><CheckLine id={`premium-plan-${tier}-billing`} text="No automatic charge" /></View>
        </View><Ionicons name={m.selected === tier ? "checkmark-circle" : "chevron-forward"} size={23} color={m.selected === tier ? P.blue : P.secondary} />
      </Pressable>;
    })}
  </View><View testID="premium-plan-disclosures" style={s.disclosures}>{["No card. No automatic renewal.", "Full Premium access during trial.", "Android protection requires permissions."].map((text, i) => <CheckLine key={text} id={`premium-plan-disclosure-${i}`} text={text} />)}</View></>;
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
  table: { borderWidth: 1, borderColor: P.border, borderRadius: 15, overflow: "hidden", backgroundColor: P.white }, tableRow: { flexDirection: "row", alignItems: "stretch", minHeight: 53, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: P.border },
  featureCell: { width: "52%", paddingHorizontal: 8, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 6 }, featureText: { flex: 1, fontSize: 13, lineHeight: 18, color: P.ink },
  columnTitle: { width: "24%", textAlign: "center", paddingVertical: 16, fontSize: 12, fontWeight: "700", color: P.ink }, premiumHeader: { color: P.blue, backgroundColor: "#DFF0FF" },
  freeText: { width: "24%", textAlign: "center", verticalAlign: "middle", alignSelf: "center", paddingHorizontal: 3, paddingVertical: 12, color: P.secondary, fontSize: 12, lineHeight: 17 }, premiumCell: { width: "24%", backgroundColor: "#EFF8FF", alignItems: "center", justifyContent: "center" }, compareNote: { marginTop: 16 },
});