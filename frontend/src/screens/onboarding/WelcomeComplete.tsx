import { Pressable, StyleSheet, Text, View } from "react-native";
import { BarChart3, BriefcaseBusiness, Check, GraduationCap, Minus, ShieldCheck } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { C, PrimaryButton, Surface, s } from "./ui";
import { Confetti, LockEmblem, WelcomeArt, WelcomeBackdrop } from "./OnboardingArt";
import { requiredProtectionReady, type ProtectionPermissions } from "@/src/lib/setup-permissions";

export function WelcomeScreen({ next, signIn }: { next: () => void; signIn: () => void }) {
  const benefits = [{ Icon: BarChart3, label: "Trade by\nplan" }, { Icon: GraduationCap, label: "Focus on\nstudies" }, { Icon: BriefcaseBusiness, label: "Get more\ndone" }, { Icon: ShieldCheck, label: "Stay in\ncontrol" }];
  return <View style={styles.welcome}>
    <WelcomeBackdrop />
    <View style={styles.skipRow}><Pressable testID="welcome-skip" onPress={next} accessibilityRole="button" style={styles.skip}><Text style={styles.skipText}>Skip</Text></Pressable></View>
    <WelcomeArt />
    <Text testID="welcome-brand" style={styles.brand}>IronLock</Text><Text testID="welcome-tagline" style={styles.tagline}>Block distractions. Build discipline.</Text>
    <View style={styles.benefits}>{benefits.map(({ Icon, label }, i) => <View key={label} style={styles.benefit}><View style={styles.benefitIcon}><Icon color="#6DBAFF" size={25} /></View><Text testID={`welcome-benefit-${i}`} style={styles.benefitText}>{label}</Text></View>)}</View>
    <View style={styles.footer}><PrimaryButton testID="welcome-get-started" title="Get started" onPress={next} /><Pressable testID="welcome-sign-in" onPress={signIn} accessibilityRole="button" style={styles.signIn}><Text style={styles.signInText}>Already have an account? <Text style={styles.signInLink}>Sign in</Text></Text></Pressable></View>
  </View>;
}
export function CompleteScreen({ permissions, lockActivated, saved }: { permissions: ProtectionPermissions; lockActivated: boolean; saved: boolean }) {
  const items = [
    { label: saved ? "Goals configured" : "Goals not yet saved", ok: saved },
    { label: saved ? "Rules set up" : "Rules not yet saved", ok: saved },
    { label: requiredProtectionReady(permissions) ? "Blocking permissions enabled" : "Permissions still need setup", ok: requiredProtectionReady(permissions) },
    { label: lockActivated ? "First lock activated" : "First lock not activated", ok: lockActivated },
  ];
  return <View style={styles.complete}>
    <View style={styles.badgeArea}><Confetti /><View style={styles.halo}><LinearGradient colors={[C.blue2, C.blue]} style={styles.badge}><LockEmblem size={106} simple /></LinearGradient></View><View style={styles.badgeCheck}><Check color={C.white} size={22} strokeWidth={3} /></View></View>
    <Text testID="onboarding-complete-title" style={styles.completeTitle}>{lockActivated ? "You’re ready!" : "Your setup is ready!"}</Text>
    <Text testID="onboarding-complete-subtitle" style={styles.completeSubtitle}>{lockActivated ? "IronLock is protecting your focus. Stay consistent and keep building the life you want." : "Your preferences are saved. Start a lock when you’re ready to protect your focus."}</Text>
    <Surface style={styles.checklist}>{items.map((item, i) => <View key={i} testID={`completion-check-${i}`} style={styles.checkline}><View style={[styles.checkIcon, !item.ok && styles.pending]}>{item.ok ? <Check size={14} color={C.white} strokeWidth={3} /> : <Minus size={14} color={C.muted} />}</View><Text style={s.rowSubtitle}>{item.label}</Text></View>)}</Surface>
  </View>;
}
const styles = StyleSheet.create({ welcome: { flex: 1, minHeight: 700, paddingHorizontal: 24, paddingBottom: 10 }, skipRow: { flexDirection: "row", justifyContent: "flex-end" }, skip: { minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "flex-end" }, skipText: { color: C.white, fontSize: 13 }, brand: { color: C.white, fontSize: 47, lineHeight: 58, textAlign: "center", fontWeight: "800", letterSpacing: -1.2 }, tagline: { color: "#9DDAFF", fontSize: 15.5, textAlign: "center", marginTop: 4 }, benefits: { flexDirection: "row", gap: 10, marginTop: 26, marginBottom: 28 }, benefit: { flex: 1, alignItems: "center", gap: 10 }, benefitIcon: { width: 52, height: 47, alignItems: "center", justifyContent: "center", backgroundColor: "#0A2048", borderColor: "#14335E", borderWidth: 1, borderRadius: 12 }, benefitText: { color: "#E1EBFF", fontSize: 11, lineHeight: 16, textAlign: "center" }, footer: { marginTop: "auto", paddingTop: 18 }, signIn: { minHeight: 48, alignItems: "center", justifyContent: "center" }, signInText: { color: "#D5E4FF", fontSize: 12 }, signInLink: { color: "#59B6FF" }, complete: { flex: 1, alignItems: "center", paddingTop: 2 }, badgeArea: { width: "100%", height: 225, alignItems: "center", justifyContent: "center" }, halo: { padding: 16, borderRadius: 100, backgroundColor: "#DFECFF" }, badge: { width: 125, height: 125, borderRadius: 63, alignItems: "center", justifyContent: "center" }, badgeCheck: { position: "absolute", top: 48, right: "25%", width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: C.blue2, borderWidth: 2, borderColor: C.bg }, completeTitle: { fontSize: 30, lineHeight: 37, color: C.navy, fontWeight: "800", textAlign: "center" }, completeSubtitle: { color: C.muted, fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 8, marginBottom: 22 }, checklist: { width: "100%", padding: 18, gap: 13 }, checkline: { flexDirection: "row", gap: 12, alignItems: "center" }, checkIcon: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.green, alignItems: "center", justifyContent: "center" }, pending: { backgroundColor: C.pale } });