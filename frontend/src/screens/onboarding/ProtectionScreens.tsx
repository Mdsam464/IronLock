import { Pressable, StyleSheet, Text, View } from "react-native";
import { Accessibility, BarChart3, BatteryCharging, Bell, BookOpen, Check, Clock3, GraduationCap, Heart, Layers, LockKeyhole, PlayCircle, Shield, ShieldCheck, type LucideIcon } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { C, CheckBox, Heading, Note, RuleRow, Surface, s, TextAction } from "./ui";
import { GOAL_LABELS, hoursLabel, selectedGoals, type Setup } from "@/src/lib/setup-model";
import { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import type { PermissionKey, ProtectionPermissions } from "@/src/lib/setup-permissions";
import type { Editor } from "./RuleScreens";

export const PERMISSIONS: { key: PermissionKey; icon: LucideIcon; title: string; subtitle: string; disclosure: string }[] = [
  { key: "usage", icon: BarChart3, title: "Usage access", subtitle: "Allows IronLock to detect app usage.", disclosure: "In Android’s Usage access screen, choose IronLock and enable access. This lets IronLock read app usage statistics. We will check the actual permission when you return." },
  { key: "accessibility", icon: Accessibility, title: "Accessibility service", subtitle: "Required for foreground app blocking.", disclosure: "Open Accessibility → Installed apps (or Downloaded services) → IronLock → Enable. IronLock uses the Accessibility Service only to detect which app is in the foreground, so it can show a lock screen and enforce the app-blocking, focus and trading limits you set. It does not read your screen content and is never used to collect, store or share personal or sensitive data. You can turn it off anytime in Android settings." },
  { key: "notifications", icon: Bell, title: "Notification access", subtitle: "For lock reminders and alerts.", disclosure: "Allow IronLock to send notifications for lock reminders and status. This does not grant access to read other apps’ notifications. Notifications are optional for blocking." },
  { key: "overlay", icon: Layers, title: "Draw over other apps", subtitle: "Show the lock screen over blocked apps.", disclosure: "Allow IronLock to display over other apps so a blocking screen can appear when you open a restricted app during a lock." },
  { key: "admin", icon: ShieldCheck, title: "Device administrator", subtitle: "Required for Nuclear Lock protection.", disclosure: "Android will ask to activate IronLock as a device administrator. This helps prevent uninstalling the app during a Nuclear Lock. Review Android’s system disclosure before enabling." },
  { key: "battery", icon: BatteryCharging, title: "Background protection", subtitle: "Recommended for reliable blocking.", disclosure: "Allow IronLock to run without battery optimization so Android is less likely to stop blocking while your phone is idle. This may use more battery." },
];

export function ProtectionScreen({ permissions, request }: { permissions: ProtectionPermissions; request: (key: PermissionKey) => void }) {
  return <><Heading testID="protection" title="Enable protection" subtitle="Allow the required permissions so IronLock can block apps and websites effectively." />
    <Surface>{PERMISSIONS.map(p => <RuleRow key={p.key} testID={`permission-${p.key}`} icon={p.icon} title={p.title} subtitle={p.subtitle} onPress={() => request(p.key)} right={
      <View testID={`permission-${p.key}-status`} style={[styles.permissionPill, permissions[p.key] === "enabled" && styles.granted]}>
        {permissions[p.key] === "enabled" && <Check size={14} color={C.green} />}<Text style={[styles.permissionLabel, permissions[p.key] === "enabled" && styles.green]}>{permissions[p.key] === "enabled" ? "Enabled" : "Setup"}</Text>
      </View>
    } />)}</Surface>
    {!NATIVE_AVAILABLE && <Note testID="native-unavailable-notice">App-blocking permissions require the IronLock Android app. You can save your setup here, but no permissions or active protection will be simulated.</Note>}
  </>;
}

export function ReviewScreen({ setup, edit }: { setup: Setup; edit: (step: number) => void }) {
  const goals = selectedGoals(setup); const focus = goals.filter(g => g !== "trading");
  return <><Heading testID="review" title="Review your setup" subtitle={"Here’s a summary of your rules.\nYou can change anything later."} />
    <View style={styles.cards}>
      <Surface><RuleRow testID="review-primary" icon={BarChart3} title="Primary goal" subtitle={GOAL_LABELS[setup.primaryGoal]} right={<TextAction testID="review-edit-primary" title="Edit" onPress={() => edit(2)} />} />
        <RuleRow testID="review-additional" icon={GraduationCap} title="Additional goals" subtitle={setup.additionalGoals.map(g => GOAL_LABELS[g]).join(", ") || "None selected"} right={<TextAction testID="review-edit-additional" title="Edit" onPress={() => edit(3)} />} /></Surface>
      {goals.includes("trading") && <Surface><RuleRow testID="review-trading" icon={BarChart3} title="Trading rules" subtitle={`Trading apps: ${setup.tradingApps.length} selected\nDaily goal: ${setup.dailyTradeLimit} trades (self-tracked)\nCooldown: ${setup.cooldownMinutes} minutes\n${hoursLabel(setup)}`} right={<TextAction testID="review-edit-trading" title="Edit" onPress={() => edit(4)} />} /></Surface>}
      {focus.map(g => <Surface key={g}><RuleRow testID={`review-focus-${g}`} icon={BookOpen} title={`${GOAL_LABELS[g]} rules`} subtitle={`Apps to block: ${setup.focusRules[g].blockedApps.length} selected\nWebsites to block: ${setup.focusRules[g].blockedWebsites.length} categories\nSession: ${setup.focusRules[g].sessionMinutes} min (${setup.focusRules[g].breakMinutes} min break)`} right={<TextAction testID={`review-edit-${g}`} title="Edit" onPress={() => edit(5)} />} /></Surface>)}
    </View>
  </>;
}

export function CommitmentScreen({ accepted, setAccepted }: { accepted: boolean; setAccepted: (value: boolean) => void }) {
  return <><Heading testID="commitment" title={"Understand the\ncommitment"} subtitle="IronLock is a tool to help you stay in control. To make it effective, please acknowledge the following:" />
    <View style={styles.cards}>
      <Surface><RuleRow testID="commitment-blocking" icon={LockKeyhole} title="Blocks are hard to bypass" subtitle="Selected apps, external browsers, app stores and device Settings are restricted during an active lock. Native permissions must remain enabled." /></Surface>
      <Surface><RuleRow testID="commitment-control" icon={ShieldCheck} title="You choose before you commit" subtitle="Review your scope and duration carefully. A Nuclear Lock cannot be paused or shortened once activated, including during a planned break." /></Surface>
      <Surface><RuleRow testID="commitment-wellbeing" icon={Heart} title="This supports your well-being" subtitle="Use IronLock responsibly. It supports better habits, not professional financial, medical or mental-health advice." /></Surface>
    </View>
    <Pressable testID="onboarding-commitment-checkbox" accessibilityRole="checkbox" aria-checked={accepted} accessibilityState={{ checked: accepted }} accessibilityValue={{ text: accepted ? "Accepted" : "Not accepted" }} onPress={() => setAccepted(!accepted)} style={styles.agreement}><CheckBox checked={accepted} /><Text testID="onboarding-commitment-label" style={[s.rowSubtitle, s.flex]}>I understand and agree to use IronLock responsibly.</Text></Pressable>
  </>;
}

export function FirstLockScreen({ setup, edit, editGoals }: { setup: Setup; edit: (field: Editor) => void; editGoals: () => void }) {
  return <><Heading testID="first-lock" title={"Activate your\nfirst lock"} subtitle="Start with your first Nuclear Lock to experience the protection you’ve configured." />
    <Surface><LinearGradient colors={[C.blue2, C.blue]} style={styles.nuclear}><Shield size={24} fill={C.white} color={C.white} /><Text testID="first-lock-card-title" style={styles.nuclearTitle}>Nuclear Lock</Text><Text style={styles.nuclearSubtitle}>Lock your selected apps and websites{"\n"}for a focused period.</Text></LinearGradient>
      <RuleRow testID="first-lock-duration" icon={Clock3} title="Duration" subtitle={`${setup.lockMinutes} minutes`} onPress={() => edit("duration")} />
      <RuleRow testID="first-lock-categories" icon={Layers} title="Categories" subtitle={selectedGoals(setup).map(g => GOAL_LABELS[g]).join(", ")} onPress={editGoals} />
      <RuleRow testID="first-lock-starts" icon={PlayCircle} title="Starts now" subtitle="Only after you confirm activation" />
    </Surface>
    <Note testID="first-lock-safety">Your whitelist stays available. External browsers, app stores and device Settings are restricted too. No pausing or early exit; breaks begin only after the lock ends.</Note>
  </>;
}
const styles = StyleSheet.create({ cards: { gap: 10 }, permissionPill: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: C.pale, paddingHorizontal: 10, minHeight: 32, borderRadius: 18 }, granted: { backgroundColor: C.greenBg }, permissionLabel: { fontSize: 12, color: C.text }, green: { color: C.green }, agreement: { flexDirection: "row", gap: 12, alignItems: "center", minHeight: 60, paddingHorizontal: 6, marginTop: 12 }, nuclear: { padding: 20, alignItems: "center", gap: 5 }, nuclearTitle: { color: C.white, fontSize: 23, fontWeight: "700" }, nuclearSubtitle: { color: C.white, opacity: 0.9, fontSize: 13, lineHeight: 18, textAlign: "center" } });