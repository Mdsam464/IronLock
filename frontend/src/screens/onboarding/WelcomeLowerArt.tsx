import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { C } from "./ui";

/** Original artwork, with accessible native buttons at its actual action coordinates. */
export function WelcomeLowerArt({ next, signIn }: { next: () => void; signIn: () => void }) {
  const [width, setWidth] = useState(291);
  const [focused, setFocused] = useState<"start" | "signin" | null>(null);
  const scale = width / 291;
  const buttonHeight = Math.max(44, 42 * scale);
  const buttonTop = 192 * scale - Math.max(0, 44 - 42 * scale) / 2;
  const signInTop = buttonTop + buttonHeight + 2;
  const frameHeight = Math.max(267 * scale, signInTop + 44);
  return <View testID="welcome-lower-section" onLayout={e => setWidth(e.nativeEvent.layout.width)} style={[styles.frame, { height: frameHeight }]}>
    <Image testID="welcome-lower-reference-art" accessible={false} accessibilityElementsHidden importantForAccessibility="no" source={require("@/src/assets/welcome-lower-reference-art.png")} resizeMode="contain" style={[styles.art, { height: 267 * scale }]} />
    <Text testID="welcome-brand" accessibilityRole="header" style={styles.semantic}>IronLock</Text>
    <Text testID="welcome-tagline" style={styles.semantic}>Block distractions. Build discipline.</Text>
    {["Trade by plan", "Focus on studies", "Get more done", "Stay in control"].map((label, i) => <Text key={label} testID={`welcome-benefit-${i}`} style={styles.semantic}>{label}</Text>)}
    <Pressable testID="welcome-get-started" accessibilityRole="button" accessibilityLabel="Get started" accessibilityHint="Choose your goals and set up IronLock" onPress={next} onFocus={() => setFocused("start")} onBlur={() => setFocused(null)}
      style={({ pressed }) => [styles.action, { left: 13 * scale, top: buttonTop, width: 264 * scale, height: buttonHeight, borderRadius: 22 * scale }, pressed && styles.pressed, focused === "start" && styles.focused]} />
    <Pressable testID="welcome-sign-in" accessibilityRole="button" accessibilityLabel="Already have an account? Sign in" onPress={signIn} onFocus={() => setFocused("signin")} onBlur={() => setFocused(null)}
      style={({ pressed }) => [styles.action, styles.signIn, { top: signInTop }, pressed && styles.pressed, focused === "signin" && styles.focused]} />
  </View>;
}

const styles = StyleSheet.create({
  frame: { width: "100%", alignSelf: "center" },
  art: { position: "absolute", left: 0, top: 0, width: "100%", pointerEvents: "none" },
  action: { position: "absolute", minHeight: 44, borderWidth: 2, borderColor: "transparent" },
  signIn: { left: 0, right: 0, height: 44, borderRadius: 10 },
  pressed: { backgroundColor: "#FFFFFF14" },
  focused: { borderColor: C.white },
  // Keep equivalent native text for VoiceOver/TalkBack without duplicating pixels.
  semantic: { position: "absolute", left: 0, top: 0, width: 1, height: 1, overflow: "hidden", color: "transparent", fontSize: 1 },
});