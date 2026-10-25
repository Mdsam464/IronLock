import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import { P } from "./premium-ui";

// No full-screen raster images: all controls, labels and surfaces draw at device density.
const TITLES: Record<number, string> = { 6: "Choose a plan", 7: "Compare plans", 9: "Frequently asked questions" };
export function PremiumArtwork({ page, busy, back, skip, next, ctaLabel, children }: {
  page: number; busy: boolean; back: () => void; skip: () => void; next: () => void; ctaLabel: string; children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  return <View testID={`premium-panel-${page}`} style={[s.panel, { width: Math.min(width - 32, 400) }]}>
    <View testID="premium-art-ready" style={s.ready} />
    {page === 1 ? <View style={s.nav}>
      <View style={s.brand}><Ionicons name="lock-closed" size={27} color={P.cyan} /><Text testID="premium-brand-title" style={s.brandTitle}>IronLock</Text></View>
      <Pressable testID="premium-art-skip" accessibilityRole="button" disabled={busy} onPress={skip} style={s.navButton}><Text testID="premium-skip-label" style={s.skip}>Skip</Text></Pressable>
    </View> : <View style={s.nav}>
      <Pressable testID="premium-art-back" accessibilityLabel="Previous Premium screen" accessibilityRole="button" disabled={busy} onPress={back} style={s.navButton}><Ionicons name="chevron-back" size={23} color={P.ink} /></Pressable>
      {page <= 5 ? <View style={s.progressGroup}><View testID="premium-panel-progress" accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 5, now: page }} style={s.track}>{[1, 2, 3, 4, 5].map(n => <View key={n} style={[s.segment, n <= page && s.segmentActive]} />)}</View><Text testID="premium-education-progress" style={s.progressLabel}>{page} / 5</Text></View> : TITLES[page] ? <Text testID={`premium-page-${page}-title`} accessibilityRole="header" style={s.navTitle}>{TITLES[page]}</Text> : <View style={s.spacer} />}
      <View style={s.navEnd} />
    </View>}
    <View testID={`premium-native-content-${page}`} style={s.content}>{children}</View>
    <Pressable testID="premium-next" accessibilityRole="button" accessibilityLabel={ctaLabel} accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={next} style={({ pressed }) => [s.button, (pressed || busy) && s.pressed]}>
      <LinearGradient colors={["#039CFF", "#006BFF"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.buttonFill}>
        {busy ? <ActivityIndicator testID="premium-next-loading" color={P.white} /> : <><Text testID="premium-next-label" style={s.buttonText}>{ctaLabel}</Text><Ionicons name="arrow-forward" color={P.white} size={21} /></>}
      </LinearGradient>
    </Pressable>
  </View>;
}
const s = StyleSheet.create({
  panel: { alignSelf: "center", paddingBottom: 8 }, ready: { position: "absolute", top: 0, width: 1, height: 1 },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, marginBottom: 17 },
  brand: { flexDirection: "row", alignItems: "center", gap: 9 }, brandTitle: { fontSize: 22, fontWeight: "700", color: P.white },
  navButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }, skip: { fontSize: 14, color: P.white },
  progressGroup: { flex: 1, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 10 }, track: { flexDirection: "row", gap: 3, width: 124 },
  segment: { flex: 1, height: 5, borderRadius: 3, backgroundColor: "#DDEBFA" }, segmentActive: { backgroundColor: "#0681FF" }, progressLabel: { fontSize: 12, color: P.secondary },
  navTitle: { flex: 1, fontSize: 20, lineHeight: 25, fontWeight: "700", color: P.ink, textAlign: "center" }, navEnd: { width: 24 }, spacer: { flex: 1 },
  content: { paddingHorizontal: 6 }, button: { marginTop: 24, borderRadius: 26, overflow: "hidden" },
  buttonFill: { minHeight: 54, paddingHorizontal: 18, paddingVertical: 14, flexDirection: "row", gap: 10, alignItems: "center", justifyContent: "center" },
  buttonText: { color: P.white, fontSize: 16, lineHeight: 21, fontWeight: "600", flexShrink: 1, textAlign: "center" }, pressed: { opacity: 0.7 },
});