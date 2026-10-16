import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check, Minus } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { C, Surface, s } from "./ui";
import { Confetti, LockEmblem, WelcomeArt, WelcomeBackdrop } from "./OnboardingArt";
import { requiredProtectionReady, type ProtectionPermissions } from "@/src/lib/setup-permissions";
import { WelcomeLowerArt } from "./WelcomeLowerArt";

export function WelcomeScreen({ next, signIn }: { next: () => void; signIn: () => void }) {
  return <View style={styles.welcome}>
    <WelcomeBackdrop />
    <View style={styles.skipRow}><Pressable testID="welcome-skip" onPress={next} accessibilityRole="button" style={styles.skip}><Text style={styles.skipText}>Skip</Text></Pressable></View>
    <View style={styles.composition}>
      <WelcomeArt />
      <WelcomeLowerArt next={next} signIn={signIn} />
    </View>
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
const styles = StyleSheet.create({
  welcome: { flex: 1, paddingHorizontal: 24, paddingBottom: 14 },
  composition: { flex: 1, justifyContent: "center", paddingVertical: 12, gap: 4 },
  skipRow: { flexDirection: "row", justifyContent: "flex-end" },
  skip: { minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "flex-end" },
  skipText: { color: C.white, fontSize: 13 },
  complete: { flex: 1, alignItems: "center", paddingTop: 2 }, badgeArea: { width: "100%", height: 225, alignItems: "center", justifyContent: "center" }, halo: { padding: 16, borderRadius: 100, backgroundColor: "#DFECFF" }, badge: { width: 125, height: 125, borderRadius: 63, alignItems: "center", justifyContent: "center" }, badgeCheck: { position: "absolute", top: 48, right: "25%", width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: C.blue2, borderWidth: 2, borderColor: C.bg }, completeTitle: { fontSize: 30, lineHeight: 37, color: C.navy, fontWeight: "800", textAlign: "center" }, completeSubtitle: { color: C.muted, fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 8, marginBottom: 22 }, checklist: { width: "100%", padding: 18, gap: 13 }, checkline: { flexDirection: "row", gap: 12, alignItems: "center" }, checkIcon: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.green, alignItems: "center", justifyContent: "center" }, pending: { backgroundColor: C.pale },
});