import { Fragment } from "react";
import { StyleSheet, Text, View } from "react-native";
import { C } from "../onboarding/ui";
import type { ArtHelpers } from "./PremiumArtwork";
import { formatTrialDate, type usePremiumOnboarding } from "./usePremiumOnboarding";

export const FAQS = [
  ["Will I be charged during the free trial?", "No. This 7-day IronLock trial needs no card and has no automatic charge. After it ends, you return to free access unless you separately confirm a subscription in Google Play."],
  ["How do I cancel?", "The no-card trial expires automatically. For a purchased subscription, open Google Play → Payments & subscriptions → Subscriptions → IronLock → Cancel subscription. Uninstalling the app does not cancel billing."],
  ["Can I use IronLock on multiple devices?", "Use Restore Purchases with the Google Play account that made the purchase. Each Android device needs its own permissions and blocking setup. Protection does not transfer automatically between phones."],
  ["What payment methods do you accept?", "Subscriptions use the payment methods Google Play offers in your country. You'll see the final currency, price and billing terms before confirming. The standalone trial requires no payment method."],
  ["What if I change my mind?", "You can skip Premium and continue free. The no-card trial expires automatically. Canceling a paid subscription stops future renewal; it does not end an active Nuclear Lock early."],
  ["Is my data safe?", "IronLock uses device-scoped access for your setup and lock data. System permissions enable app blocking and usage measurement. Read the Privacy Policy for the details of data collection, storage and deletion."],
];
type Model = ReturnType<typeof usePremiumOnboarding>;
export function PremiumLiveFields({ art, model: m, faq }: { art: ArtHelpers; model: Model; faq: (index: number) => void }) {
  const { Field, Hit, scale } = art;
  const end = formatTrialDate(m.status?.trial_ends_at || m.estimatedEnd);
  const annual = m.plans.find(p => p.tier === "annual"), monthly = m.plans.find(p => p.tier === "monthly");
  const savings = annual && monthly && monthly.amount > 0 ? Math.max(0, Math.round((1 - annual.amount / (monthly.amount * 12)) * 100)) : 0;
  switch (m.page) {
    case 2: return <Field id="premium-trading-benefits" rect={[397, 303, 598, 337]} text="Set trading limits, take impulse breaks, and follow your own rules." />;
    case 4: return <><Field id="premium-timeline-reminders" rect={[1017, 347, 1209, 383]} text="In-app reminders 2 days and 1 day before expiry. Notifications optional." /><Field id="premium-auto-renew-heading" rect={[1017, 405, 1209, 422]} text="No automatic renewal" bold color={C.navy} /><Field id="premium-auto-renew-explanation" rect={[1017, 425, 1209, 473]} text={`Trial ends ${end}. No charge unless you separately subscribe in Google Play.`} /></>;
    case 5: return <><Field id="premium-reminder-example-two-days" rect={[1310, 286, 1499, 328]} text="Your IronLock trial ends in 2 days. No automatic charge." size={10} /><Field id="premium-reminder-example-one-day" rect={[1309, 370, 1500, 398]} text="Your free trial ends tomorrow. No automatic charge." size={10} /><Field id="premium-reminder-features" rect={[1357, 426, 1507, 505]} text={"Optional notifications\nIn-app reminders\nClear trial end date\nNo automatic charge"} size={11} /><Hit rect={[1268, 414, 1515, 512]} id="premium-enable-reminders" label="Enable optional trial notifications" onPress={m.enableReminders} /></>;
    case 6: return <>
      {(["monthly", "annual"] as const).map((tier, i) => <Hit key={tier} rect={i ? [155, 650, 290, 689] : [27, 650, 155, 689]} id={`premium-tab-${tier}`} label={`Select ${tier} plan`} onPress={() => m.select(tier)} selected={m.selected === tier}><View style={[s.tab, { backgroundColor: m.selected === tier ? C.blue : C.pale }]}><Text style={[s.tabText, { color: m.selected === tier ? C.white : C.text, fontSize: 11 * scale }]}>{tier === "annual" ? `Annual${savings ? `\nSave ${savings}%` : ""}` : "Monthly"}</Text></View></Hit>)}
      {(["annual", "monthly"] as const).map((tier, i) => { const plan = m.plans.find(p => p.tier === tier); const y = i ? 837 : 740; return <Fragment key={tier}>
        <Field id={`premium-plan-${tier}-terms`} rect={[103, y, 258, y + 49]} text={`7-day no-card trial\n${plan ? `${plan.price}/${plan.period} optional` : "Price unavailable"}\nNo automatic charge`} size={10.5} />
        <Hit rect={i ? [27, 806, 290, 892] : [27, 705, 290, 798]} id={`premium-plan-${tier}`} label={`${tier}: ${plan?.price || "price unavailable"} per ${plan?.period || tier}. Optional after your no-card trial.`} selected={m.selected === tier} onPress={() => m.select(tier)}><View style={[s.selection, { borderColor: m.selected === tier ? C.blue : C.border }]} /></Hit>
      </Fragment>; })}
      <Field id="premium-plan-disclosures" rect={[73, 902, 283, 950]} text={"No card. No automatic renewal.\nFull Premium access during trial.\nAndroid protection requires permissions."} size={10} />
    </>;
    case 7: return <>{[ ["Apps & websites", "Soft lock"], ["Trading limits", "Included"], ["Custom schedules", "Included"], ["Nuclear Lock", "Limited"], ["Longer locks", "Ad credits"], ["Ad-free focus", "With ads"], ["Usage insights", "Included"], ["Focus ledger", "Included"] ].map(([label, free], i) => <Fragment key={label}><Field id={`premium-comparison-feature-${i}`} rect={[367, 686 + i * 30.6, 474, 704 + i * 30.6]} text={label} size={10} color={C.navy} /><Field id={`premium-comparison-free-${i}`} rect={[485, 686 + i * 30.6, 534, 704 + i * 30.6]} text={free} size={9} center /></Fragment>)}</>;
    case 8: return <><Field id="premium-cancel-detail" rect={[679, 746, 905, 762]} text="Purchased plan? Cancel in Google Play." size={10} /><Field id="premium-keep-trial-detail" rect={[711, 850, 909, 884]} text="Your no-card trial expires automatically. No cancellation required." size={10} /><Field id="premium-manage-detail" rect={[711, 920, 909, 949]} text="Manage paid subscriptions in Google Play at any time." size={10} /></>;
    case 9: return <><Field id="premium-faq-first-answer" rect={[967, 696, 1204, 741]} text="No. Enjoy 7 days with no card and no automatic charge. Subscribe separately in Google Play if you choose." size={10} />{FAQS.map(([question], i) => { const y = 746 + (i - 1) * Math.max(37, 44 / scale); return <Hit key={question} id={`premium-faq-${i}`} label={question} rect={i === 0 ? [956, 660, 1219, 696] : [956, y, 1219, y + 44 / scale]} onPress={() => faq(i)} />; })}</>;
    case 10: return <><Field id="premium-success-status" rect={[1281, 783, 1498, 813]} text={m.status?.is_trial ? "Your IronLock Premium trial is now active." : "Your IronLock Premium access is active."} size={11} center />{[
      "Premium features unlocked",
      m.status?.is_trial ? `Trial ends ${formatTrialDate(m.status.trial_ends_at)}` : m.status?.tier === "lifetime" ? "Lifetime access" : `Access until ${formatTrialDate(m.status?.current_period_end)}`,
      m.status?.is_trial ? "In-app trial reminders enabled" : "Manage your plan in Google Play",
      m.status?.is_trial ? "No automatic charge" : "Your setup is ready to confirm",
    ].map((text, i) => <Field key={i} id={`premium-success-detail-${i}`} rect={[1318, 836 + i * 22.5, 1508, 857 + i * 22.5]} text={text} size={10} color={C.navy} />)}</>;
    default: return null;
  }
}
const s = StyleSheet.create({ tab: { flex: 1, borderRadius: 30, alignItems: "center", justifyContent: "center" }, tabText: { textAlign: "center" }, selection: { ...StyleSheet.absoluteFillObject, borderWidth: 1.5, borderRadius: 16 } });