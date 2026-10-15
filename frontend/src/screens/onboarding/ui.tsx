import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowLeft, ArrowRight, Check, ChevronRight, Info, X, type LucideIcon } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ReactNode } from "react";

export const C = { bg: "#F3F7FF", white: "#FFFFFF", navy: "#101A43", blue: "#1677FF", blue2: "#2F8BFF", pale: "#EAF2FF", border: "#DFE8F7", text: "#172341", muted: "#65769D", green: "#159B70", greenBg: "#E5F8EF", red: "#F04452", redBg: "#FFF0F2", orange: "#FF9E20", purple: "#8B5CF6" };

export function PrimaryButton({ title, onPress, disabled, busy, testID }: { title: string; onPress: () => void; disabled?: boolean; busy?: boolean; testID: string }) {
  return <Pressable testID={testID} onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
    style={({ pressed }) => [s.buttonWrap, (disabled || busy) && s.disabled, pressed && s.pressed]}>
    <LinearGradient colors={[C.blue2, C.blue]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.button}>
      {busy ? <ActivityIndicator testID={`${testID}-loading`} color={C.white} /> : <><Text testID={`${testID}-label`} style={s.buttonText}>{title}</Text><ArrowRight color={C.white} size={21} /></>}
    </LinearGradient>
  </Pressable>;
}

export function ProgressHeader({ step, back, skip, disabled }: { step: number; back?: () => void; skip?: () => void; disabled?: boolean }) {
  return <View style={s.progressHeader}>
    {back ? <Pressable testID="onboarding-back" accessibilityLabel="Go back" accessibilityRole="button" disabled={disabled} onPress={back} style={s.back}><ArrowLeft size={20} color={C.navy} /></Pressable> : null}
    <View testID="onboarding-progress" accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 10, now: step }} style={s.progressTrack}>
      <LinearGradient colors={[C.blue2, C.blue]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.progressFill, { width: `${step * 10}%` }]} />
    </View>
    <Text testID="onboarding-step-number" style={s.progressText}>{step} / 10</Text>
    {skip ? <Pressable testID="onboarding-skip" onPress={skip} disabled={disabled} accessibilityRole="button" style={s.skip}><Text style={s.link}>Skip</Text></Pressable> : <View style={s.skip} />}
  </View>;
}

export function Heading({ title, subtitle, testID }: { title: string; subtitle: string; testID: string }) {
  return <View style={s.heading}><Text testID={`${testID}-title`} style={s.headingTitle}>{title}</Text><Text testID={`${testID}-subtitle`} style={s.headingSubtitle}>{subtitle}</Text></View>;
}
export function Surface({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  return <View testID={testID} style={[s.surface, style]}>{children}</View>;
}
export function CheckBox({ checked, round }: { checked: boolean; round?: boolean }) {
  return <View style={[s.checkbox, round && s.round, checked && s.checked]}>{checked && <Check size={14} color={C.white} strokeWidth={3} />}</View>;
}
export function RuleRow({ icon: Icon, title, subtitle, children, onPress, color = C.blue, testID, right }: {
  icon: LucideIcon; title: string; subtitle?: string; children?: ReactNode; onPress?: () => void; color?: string; testID: string; right?: ReactNode;
}) {
  const content = <>
    <View style={s.icon}><Icon size={26} color={color} strokeWidth={2} /></View>
    <View style={s.flex}><Text testID={`${testID}-title`} style={s.rowTitle}>{title}</Text>{subtitle ? <Text testID={`${testID}-value`} style={s.rowSubtitle}>{subtitle}</Text> : null}{children}</View>
    {right ?? (onPress ? <ChevronRight color={C.muted} size={20} /> : null)}
  </>;
  return onPress ? <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, pressed && s.pressed]}>{content}</Pressable>
    : <View testID={testID} style={s.row}>{content}</View>;
}
export function Note({ children, testID, danger = false }: { children: ReactNode; testID: string; danger?: boolean }) {
  return <View testID={testID} accessibilityRole={danger ? "alert" : undefined} style={[s.note, danger && s.dangerNote]}><Info color={danger ? C.red : C.blue} size={20} /><Text style={[s.noteText, danger && s.dangerText]}>{children}</Text></View>;
}
export function Sheet({ title, visible, onClose, children }: { title: string; visible: boolean; onClose: () => void; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={[s.scrim, { width, height }]}><SafeAreaView testID="onboarding-editor" style={[s.sheet, { maxHeight: height * 0.86 }]} edges={["bottom"]}>
      <View style={s.sheetHeader}><Text testID="onboarding-editor-title" style={s.sheetTitle}>{title}</Text><Pressable testID="onboarding-editor-close" onPress={onClose} accessibilityLabel="Close editor" accessibilityRole="button" style={s.close}><X color={C.navy} size={23} /></Pressable></View>
      <ScrollView style={s.sheetScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.sheetBody}>{children}</ScrollView>
    </SafeAreaView></View>
  </Modal>;
}
export function TextAction({ title, onPress, testID, disabled = false }: { title: string; onPress: () => void; testID: string; disabled?: boolean }) {
  return <Pressable testID={testID} onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [s.textAction, pressed && s.pressed]}><Text style={s.link}>{title}</Text></Pressable>;
}
export const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 }, pressed: { opacity: 0.7, transform: [{ scale: 0.99 }] }, disabled: { opacity: 0.45 },
  buttonWrap: { width: "100%", borderRadius: 21, shadowColor: C.blue, shadowOpacity: 0.17, shadowOffset: { width: 0, height: 6 }, shadowRadius: 13, elevation: 3 },
  button: { minHeight: 54, borderRadius: 21, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, padding: 14 }, buttonText: { color: C.white, fontSize: 16, fontWeight: "700" },
  progressHeader: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 54, paddingHorizontal: 16 }, back: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginLeft: -8 },
  progressTrack: { height: 5, flex: 1, borderRadius: 5, backgroundColor: C.border, overflow: "hidden" }, progressFill: { height: 5, borderRadius: 5 }, progressText: { color: C.muted, fontSize: 11, minWidth: 40, textAlign: "center" }, skip: { minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" }, link: { color: C.blue, fontSize: 14, fontWeight: "600" },
  heading: { marginTop: 12, marginBottom: 23 }, headingTitle: { fontSize: 27, lineHeight: 32, fontWeight: "800", letterSpacing: -0.7, color: C.navy }, headingSubtitle: { fontSize: 15, lineHeight: 21, color: C.muted, marginTop: 9 },
  surface: { backgroundColor: C.white, borderRadius: 18, overflow: "hidden", borderColor: C.border, borderWidth: StyleSheet.hairlineWidth },
  row: { minHeight: 76, paddingHorizontal: 14, paddingVertical: 13, flexDirection: "row", alignItems: "center", gap: 12 }, icon: { width: 32, alignItems: "center" }, rowTitle: { fontSize: 15, lineHeight: 20, color: C.text, fontWeight: "600" }, rowSubtitle: { fontSize: 12.5, lineHeight: 18, color: C.muted, marginTop: 3 },
  checkbox: { width: 21, height: 21, borderRadius: 4, borderColor: C.muted, borderWidth: 1, alignItems: "center", justifyContent: "center" }, round: { borderRadius: 12 }, checked: { backgroundColor: C.blue, borderColor: C.blue },
  note: { flexDirection: "row", gap: 11, padding: 15, backgroundColor: C.pale, borderRadius: 14, marginTop: 18 }, noteText: { flex: 1, fontSize: 12.5, lineHeight: 19, color: C.muted }, dangerNote: { backgroundColor: C.redBg }, dangerText: { color: C.red },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: "#101A4366", justifyContent: "flex-end" }, sheet: { backgroundColor: C.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26 }, sheetScroll: { flexGrow: 0, flexShrink: 1 }, sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 22, paddingTop: 14, paddingBottom: 10 }, sheetTitle: { color: C.navy, fontSize: 21, fontWeight: "800", flex: 1 }, close: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }, sheetBody: { paddingHorizontal: 22, paddingBottom: 22, gap: 10 }, textAction: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
});