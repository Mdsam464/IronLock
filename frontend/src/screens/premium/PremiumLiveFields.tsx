import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Body, Card, CheckLine, Feature, Heading, P, u } from "./premium-ui";
import { CelebrationIllustration } from "./PremiumIllustrations";
import { BenefitsPremium, RemindersPremium, TrialPremium, UseCasesPremium, WelcomePremium } from "./PremiumEducation";
import { ChoosePlanPremium, ComparePremium } from "./PremiumPlans";
import { formatTrialDate, type PremiumOnboardingModel } from "./usePremiumOnboarding";

export const FAQS = [
  ["Will I be charged during the free trial?", "No. This 7-day IronLock trial needs no card and has no automatic charge. After it ends, you return to free access unless you separately confirm a subscription in Google Play."],
  ["How do I cancel?", "The no-card trial expires automatically. For a purchased subscription, open Google Play → Payments & subscriptions → Subscriptions → IronLock → Cancel subscription. Uninstalling the app does not cancel billing."],
  ["Can I use IronLock on multiple devices?", "Use Restore Purchases with the Google Play account that made the purchase. Each Android device needs its own permissions and blocking setup. Protection does not transfer automatically between phones."],
  ["What payment methods do you accept?", "Subscriptions use the payment methods Google Play offers in your country. You'll see the final currency, price and billing terms before confirming. The standalone trial requires no payment method."],
  ["What if I change my mind?", "You can skip Premium and continue free. The no-card trial expires automatically. Canceling a paid subscription stops future renewal; it does not end an active Nuclear Lock early."],
  ["Is my data safe?", "IronLock uses device-scoped access for your setup and lock data. System permissions enable app blocking and usage measurement. Read the Privacy Policy for the details of data collection, storage and deletion."],
];

function CancelPremium() {
  return <><View style={u.intro}><Heading id="premium-cancel-title">No commitment.{"\n"}Cancel anytime.</Heading><Body id="premium-cancel-description">Your subscription is flexible and completely in your control.</Body></View><View style={u.stack}>
    <Feature id="premium-cancel-card" detailId="premium-cancel-detail" icon="shield-checkmark" color={P.green} title="Cancel anytime" detail="Purchased plan? Cancel in Google Play." />
    <Feature id="premium-no-charge-card" icon="card" title="No charges during trial" detail="You won't be charged for 7 days." />
    <Feature id="premium-keep-trial-card" detailId="premium-keep-trial-detail" icon="lock-closed" title="Keep using until trial ends" detail="Your no-card trial expires automatically. No cancellation required." />
    <Feature id="premium-manage-card" detailId="premium-manage-detail" icon="refresh" title="Easy to manage" detail="Manage paid subscriptions in Google Play at any time." />
  </View></>;
}
function QuestionsPremium({ faq }: { faq: (index: number) => void }) {
  return <View style={s.questions}>{FAQS.map(([question], i) => <Card key={question} id={`premium-faq-card-${i}`} style={s.questionCard}>
    <Pressable testID={`premium-faq-${i}`} accessibilityRole="button" accessibilityLabel={question} onPress={() => faq(i)} style={({ pressed }) => [s.question, pressed && s.pressed]}><Text testID={`premium-faq-label-${i}`} style={s.questionText}>{question}</Text><Ionicons name={i === 0 ? "chevron-up" : "chevron-down"} color={P.ink} size={18} /></Pressable>
    {i === 0 && <View style={s.answer}><Body id="premium-faq-first-answer">No. Enjoy 7 days with no card and no automatic charge. Subscribe separately in Google Play if you choose.</Body></View>}
  </Card>)}</View>;
}
function SuccessPremium({ model: m }: { model: PremiumOnboardingModel }) {
  const details = ["Premium features unlocked", m.status?.is_trial ? `Trial ends ${formatTrialDate(m.status.trial_ends_at)}` : m.status?.tier === "lifetime" ? "Lifetime access" : `Access until ${formatTrialDate(m.status?.current_period_end)}`, m.status?.is_trial ? "In-app trial reminders enabled" : "Manage your plan in Google Play", m.status?.is_trial ? "No automatic charge" : "Your setup is ready to confirm"];
  return <><CelebrationIllustration /><View style={u.intro}><Heading id="premium-success-title" center>{"You're all set!"}</Heading><Body id="premium-success-status" center>{m.status?.is_trial ? "Your IronLock Premium trial is now active." : "Your IronLock Premium access is active."}</Body></View><Card id="premium-success-details">{details.map((text, i) => <CheckLine key={i} text={text} id={`premium-success-detail-${i}`} />)}</Card></>;
}

export function PremiumLiveFields({ model: m, faq }: { model: PremiumOnboardingModel; faq: (index: number) => void }) {
  switch (m.page) {
    case 1: return <WelcomePremium />;
    case 2: return <BenefitsPremium />;
    case 3: return <UseCasesPremium />;
    case 4: return <TrialPremium model={m} />;
    case 5: return <RemindersPremium model={m} />;
    case 6: return <ChoosePlanPremium model={m} />;
    case 7: return <ComparePremium />;
    case 8: return <CancelPremium />;
    case 9: return <QuestionsPremium faq={faq} />;
    case 10: return <SuccessPremium model={m} />;
    default: return null;
  }
}
const s = StyleSheet.create({ questions: { gap: 10 }, questionCard: { padding: 0 }, question: { minHeight: 54, paddingHorizontal: 13, paddingVertical: 13, flexDirection: "row", gap: 10, alignItems: "center" }, questionText: { flex: 1, color: P.ink, fontSize: 15, fontWeight: "600", lineHeight: 21 }, answer: { paddingHorizontal: 13, paddingBottom: 15 }, pressed: { opacity: 0.7 } });