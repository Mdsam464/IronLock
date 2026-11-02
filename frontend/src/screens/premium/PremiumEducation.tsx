import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Body, Card, CheckLine, Feature, Heading, IconBadge, P, u, type IconName } from "./premium-ui";
import { HeroIllustration, PhoneIllustration } from "./PremiumIllustrations";
import { formatTrialDate, type PremiumOnboardingModel } from "./usePremiumOnboarding";

export function WelcomePremium() {
  return <>
    <HeroIllustration />
    <Text testID="premium-hero-title" accessibilityRole="header" style={s.heroTitle}>Unlock a{"\n"}<Text style={s.heroAccent}>More Focused{"\n"}You</Text></Text>
    <Text testID="premium-hero-description" style={s.heroDescription}>Block distracting apps and websites. Trade with discipline. Study. Be more productive. Stay in control.</Text>
    <View testID="premium-intro-dots" style={s.dots}>{[1, 2, 3, 4, 5].map(n => <View key={n} style={[s.dot, n === 1 && s.activeDot]} />)}</View>
  </>;
}
export function BenefitsPremium() {
  return <><View style={u.intro}><Heading id="premium-benefits-title">Get the most{"\n"}out of IronLock</Heading><Body id="premium-benefits-description">Upgrade to Premium and unlock everything you need to stay focused and in control.</Body></View>
    <View style={u.stack}>
      <Feature id="premium-blocking-benefit" icon="shield-checkmark" title="Advanced app & website blocking" detail="Block apps, websites and categories with powerful rules." />
      <Feature id="premium-trading-benefit" detailId="premium-trading-benefits" icon="bar-chart" title="Trading discipline tools" detail="Daily loss limits, impulse breaks and a broker circuit breaker that locks you out when you tilt." />
      <Feature id="premium-schedules-benefit" icon="calendar" title="Custom schedules" detail="Create time-based locks for work, study, or trading hours." />
      <Feature id="premium-nuclear-benefit" icon="lock-closed" title="Nuclear Lock" detail="One-tap deep lock to remove temptation anytime." />
    </View>
    <Card id="premium-emotional-trading-card" style={s.psych}>
      <View style={s.psychHead}>
        <IconBadge icon="pulse" color={P.white} background={P.red} round />
        <Text testID="premium-emotional-title" style={u.cardTitle}>Beat emotional trading</Text>
      </View>
      {[
        "Stop revenge trading after a red day",
        "Block panic & FOMO entries",
        "Forced cool-off breaks when you're on tilt",
        "Daily loss & trade-count limits lock you out",
      ].map((t, i) => <CheckLine key={t} id={`premium-emotional-${i}`} text={t} />)}
    </Card></>;
}
const USE_CASES: { title: string; detail: string; icon: IconName; color: string; background: string }[] = [
  { title: "Trading discipline", detail: "Prevent overtrading and stick to your plan.", icon: "stats-chart", color: P.blue, background: P.ice },
  { title: "Study focus", detail: "Block distractions during study sessions.", icon: "school", color: P.green, background: P.mint },
  { title: "Productivity", detail: "Get meaningful work done.", icon: "briefcase", color: P.purple, background: P.lavender },
  { title: "Adult content protection", detail: "Block explicit content and set healthy boundaries.", icon: "shield-half", color: P.red, background: P.pink },
];
export function UseCasesPremium() {
  return <><View style={u.intro}><Heading id="premium-use-cases-title">Designed for{"\n"}every use case</Heading><Body id="premium-use-cases-description">{"Whether you're a trader, student, or just want fewer distractions, IronLock helps you build better habits."}</Body></View><View style={s.grid}>
    {USE_CASES.map((item, i) => <View key={item.title} testID={`premium-use-case-${i}`} style={[s.tile, { backgroundColor: item.background }]}><Ionicons name={item.icon} size={31} color={item.color} style={s.tileIcon} /><Text testID={`premium-use-case-${i}-title`} style={u.cardTitle}>{item.title}</Text><Text testID={`premium-use-case-${i}-description`} style={s.tileBody}>{item.detail}</Text></View>)}
  </View></>;
}
export function TrialPremium({ model: m }: { model: PremiumOnboardingModel }) {
  const end = formatTrialDate(m.status?.trial_ends_at || m.estimatedEnd);
  const items: { title: string; detail: string; icon: IconName; id: string }[] = [
    { title: "Start today", detail: "Get instant access to all Premium features.", icon: "play", id: "premium-trial-start-detail" },
    { title: "Enjoy Premium", detail: "Use all features free for 7 days. No limits, no restrictions.", icon: "ribbon", id: "premium-trial-access-detail" },
    { title: "We'll remind you", detail: "In-app reminders 2 days and 1 day before expiry. Notifications optional.", icon: "notifications", id: "premium-timeline-reminders" },
    { title: "No automatic renewal", detail: `Trial ends ${end}. No charge unless you separately subscribe in Google Play.`, icon: "card", id: "premium-auto-renew-explanation" },
  ];
  return <><View style={u.intro}><Heading id="premium-trial-how-title">How your{"\n"}7-day free trial works</Heading><Body id="premium-trial-how-description">Try all Premium features free for 7 days. Manage or cancel anytime.</Body></View>
    <View style={s.timeline}>{items.map((item, i) => <View key={item.id} style={s.timelineRow}>
      {i < 3 && <View style={s.timelineLine} />}<IconBadge icon={item.icon} color={P.white} background={P.blue} round />
      <View style={u.flex}><Text testID={i === 3 ? "premium-auto-renew-heading" : `premium-timeline-title-${i}`} style={u.cardTitle}>{item.title}</Text><Body id={item.id}>{item.detail}</Body></View>
    </View>)}</View><Card id="premium-free-trial-info" style={s.info}><Ionicons name="information-circle-outline" size={22} color={P.blue} /><Text testID="premium-no-charge-notice" style={s.infoText}>{"You won't be charged during your 7-day free trial."}</Text></Card></>;
}
export function RemindersPremium({ model: m }: { model: PremiumOnboardingModel }) {
  return <><View style={u.intro}><Heading id="premium-reminders-title">{"We'll remind you\nbefore your trial ends"}</Heading><Body id="premium-reminders-description">{"Never get charged unexpectedly. You'll receive clear reminders."}</Body></View>
    <PhoneIllustration />
    <Pressable testID="premium-enable-reminders" accessibilityRole="button" accessibilityLabel="Enable optional trial notifications" disabled={m.busy} onPress={m.enableReminders} style={({ pressed }) => [s.reminderCard, pressed && s.pressed]}>
      <IconBadge icon="notifications" /><View style={u.flex}>{["Optional notifications", "In-app reminders", "Clear trial end date", "No automatic charge"].map((text, i) => <CheckLine key={text} id={`premium-reminder-feature-${i}`} text={text} />)}</View>
    </Pressable>
    <Text testID="premium-reminder-tap-hint" style={s.hint}>Tap above to enable optional notifications</Text>
  </>;
}
const s = StyleSheet.create({
  heroTitle: { color: P.white, fontSize: 36, lineHeight: 41, fontWeight: "800", letterSpacing: -0.8, marginBottom: 14 }, heroAccent: { color: P.cyan }, heroDescription: { color: "#BDD5ED", fontSize: 16, lineHeight: 23 },
  dots: { flexDirection: "row", gap: 7, alignSelf: "center", marginTop: 28, marginBottom: 2 }, dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#2E4675" }, activeDot: { width: 26, backgroundColor: "#0094FF" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 }, tile: { width: "48%", flexGrow: 1, flexBasis: "45%", padding: 17, borderRadius: 17, minHeight: 198 }, tileIcon: { marginBottom: 15 }, tileBody: { fontSize: 14, lineHeight: 20, color: P.secondary },
  timeline: { gap: 20, paddingBottom: 18 }, timelineRow: { flexDirection: "row", gap: 17, position: "relative" }, timelineLine: { position: "absolute", top: 40, bottom: -25, left: 22, width: 2, backgroundColor: "#B5D8FF" },
  info: { flexDirection: "row", gap: 10, backgroundColor: "#E3F2FF", padding: 12 }, infoText: { flex: 1, fontSize: 14, lineHeight: 20, color: P.secondary },
  reminderCard: { flexDirection: "row", alignItems: "center", gap: 15, padding: 15, borderRadius: 17, backgroundColor: P.white, marginTop: 19, minHeight: 44 }, hint: { textAlign: "center", fontSize: 12, lineHeight: 18, color: P.secondary, marginTop: 10 }, pressed: { opacity: 0.7 },
  psych: { marginTop: 14, padding: 15, gap: 4 }, psychHead: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 8 },
});