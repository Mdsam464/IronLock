import { useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { activeTimerLabel } from "@/src/lib/lock-clock";
import type { ActiveSession } from "@/src/hooks/useActiveLock";
import { ActiveLockRing } from "./ActiveLockRing";

const CATEGORY_NAMES: Record<string, string> = { adult: "Adult content", gambling: "Gambling", social_media: "Social media", trading: "Trading" };
export const categoryName = (key: string) => CATEGORY_NAMES[key] ?? key.replaceAll("_", " ");
type Props = {
  session: ActiveSession; remaining: number; progress: number; quote: string; offline: boolean; clockShift: boolean;
  onBrowser: () => void; onRules: () => void; onFocus: () => void; onSettings: () => void; onSealed: () => void;
};

function ArtAction({ testID, label, hint, onPress, style }: { testID: string; label: string; hint?: string; onPress: () => void; style: ViewStyle }) {
  const [focused, setFocused] = useState(false);
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={({ pressed }) => [styles.action, style, pressed && styles.pressed, focused && styles.focused]} />;
}

export function ActiveLockArtwork(props: Props) {
  const { session, remaining, progress, quote, offline, clockShift } = props;
  const [width, setWidth] = useState(390);
  const scale = width / 852;
  const box = (x: number, y: number, w: number, h: number): Pick<ViewStyle, "position" | "left" | "top" | "width" | "height"> => ({ position: "absolute", left: x * scale, top: (y - 65) * scale, width: w * scale, height: h * scale });
  const actionBox = (x: number, y: number, w: number, h: number): ViewStyle => ({ ...box(x, y, w, h), minHeight: 44, minWidth: 44 });
  const timer = activeTimerLabel(remaining);
  const categories = session.categories;
  const category = categories.length === 1 ? categoryName(categories[0]) : categories.length > 1 ? `${categories.length} categories` : "Custom rules";
  const detail = `${session.custom_block_packages.length} custom apps · ${session.custom_block_domains?.length ?? 0} website rules${categories.length ? ` · ${categories.length} groups` : ""}. View Rules for details.`;
  const progressText = remaining === 0 ? "Confirming completion…" : `${Math.floor(progress)}% complete · ${offline ? "last server sync" : "server-synced"}`;
  const statusText = clockShift ? "VAULT SEALED · CLOCK CHANGE DETECTED" : "VAULT SEALED · SERVER-TIMED";

  return <View testID="active-lock-artwork" onLayout={event => setWidth(event.nativeEvent.layout.width)} style={[styles.canvas, { height: 1675 * scale }]}>
    <Image testID="active-lock-reference-image" accessible={false} accessibilityElementsHidden importantForAccessibility="no" source={require("@/src/assets/active-lock-reference.png")} resizeMode="contain" style={styles.image} />
    <ActiveLockRing key={session.session_id} remaining={remaining} duration={session.duration_seconds} />
    <Text testID="active-lock-brand" style={styles.semantic}>IronLock — Active</Text>
    <Text testID="active-lock-label" style={styles.semantic}>Time remaining: hours, minutes, seconds</Text>
    <Text testID="active-lock-timer" accessibilityLabel={`Time remaining ${timer}`} style={[styles.timer, box(238, 400, 380, 86), { fontSize: 80 * scale * Math.min(1, 8 / timer.length), lineHeight: 88 * scale }]}>{timer}</Text>
    <Text testID="active-lock-progress-label" style={[styles.progressLabel, box(280, 812, 377, 35), { fontSize: 22 * scale, lineHeight: 32 * scale }]} numberOfLines={1}>{progressText}</Text>
    <View testID="active-lock-progress" accessible accessibilityRole="progressbar" accessibilityLabel="Lock completion" accessibilityValue={{ min: 0, max: 100, now: Math.floor(progress), text: `${Math.floor(progress)}% complete` }} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(progress)} aria-valuetext={`${Math.floor(progress)}% complete`} style={[styles.track, box(133, 860, 587, 15), { borderRadius: 9 * scale }]}>
      <View style={[styles.fill, { width: `${progress}%` }]} />
    </View>
    <Text testID="active-lock-quote" accessibilityLabel={quote} numberOfLines={2} style={[styles.quote, box(150, 958, 460, 90), { fontSize: 31 * scale, lineHeight: 43 * scale }]}>{quote}</Text>
    <Text testID="active-lock-category" style={[styles.category, box(369, 1163, 176, 37), { fontSize: 23 * scale, lineHeight: 34 * scale }]} numberOfLines={1} adjustsFontSizeToFit>{category}</Text>
    <Text testID="active-lock-scope" style={[styles.scope, box(126, 1226, 601, 40), { fontSize: 20 * scale, lineHeight: 20 * scale }]} numberOfLines={2}>{detail}</Text>
    <Text testID="active-lock-sealed-status" style={[styles.sealed, box(133, 1629, 572, 41), { fontSize: 18 * scale, lineHeight: 38 * scale }]} numberOfLines={1}>{statusText}</Text>
    <ArtAction testID="lock-active-exit-attempt" label="Why the vault is sealed" onPress={props.onSealed} style={actionBox(721, 70, 120, 108)} />
    <ArtAction testID="lock-active-open-safe-browser" label="Open Safe Browser" hint="Browse non-harmful sites without breaking the lock" onPress={props.onBrowser} style={{ ...actionBox(43, 1285, 765, 146), borderRadius: 42 * scale }} />
    <ArtAction testID="lock-active-view-rules" label="View Rules" hint="Read-only details of the active lock" onPress={props.onRules} style={actionBox(43, 1469, 241, 98)} />
    <ArtAction testID="lock-active-focus-mode" label="Focus Mode" hint="Open your Focus Ledger" onPress={props.onFocus} style={actionBox(304, 1469, 241, 98)} />
    <ArtAction testID="lock-active-settings" label="Settings" hint="Open in-app settings without ending this lock" onPress={props.onSettings} style={actionBox(567, 1469, 241, 98)} />
    <ArtAction testID="lock-active-security-info" label="About the server-synced timer" onPress={props.onSealed} style={actionBox(718, 1601, 90, 105)} />
  </View>;
}

const styles = StyleSheet.create({
  canvas: { width: "100%", maxWidth: 480, alignSelf: "center" },
  image: { ...StyleSheet.absoluteFillObject, width: "100%", height: "100%", pointerEvents: "none" },
  semantic: { position: "absolute", width: 1, height: 1, color: "transparent", fontSize: 1, overflow: "hidden" },
  timer: { color: "#F2FFFF", fontWeight: "700", textAlign: "center", fontVariant: ["tabular-nums"], fontFamily: Platform.select({ ios: "Helvetica Neue", android: "sans-serif-condensed", default: "Arial" }), textShadowColor: "#7DE9FF", textShadowRadius: 5, textShadowOffset: { width: 0, height: 0 } },
  progressLabel: { color: "#7D91AD", textAlign: "center" },
  track: { backgroundColor: "#CCDDF3", overflow: "hidden" }, fill: { height: "100%", backgroundColor: "#087AFF", borderRadius: 10 },
  quote: { color: "#061A38", fontStyle: "italic", fontWeight: "500" },
  category: { color: "#101D39", fontWeight: "700", textAlign: "center" },
  scope: { color: "#7E8DA8", textAlign: "center" },
  sealed: { color: "#169B70", textAlign: "center", fontWeight: "500" },
  action: { borderRadius: 14, borderWidth: 2, borderColor: "transparent" }, pressed: { backgroundColor: "#FFFFFF22" }, focused: { borderColor: "#1677FF" },
});