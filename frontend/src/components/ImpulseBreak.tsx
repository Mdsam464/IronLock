// Impulse Break — an intentional interruption between an emotional urge and
// an action. Breathing animation, grounding prompts, a reflection question
// and a reminder of the user's own rules, gated behind a countdown.
//
// This is a PAUSE to help you think clearly. It is deliberately NOT sold as a
// guaranteed way to prevent losses.
import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, Pressable, Animated, Easing, ScrollView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, radii, space } from "@/src/lib/theme";
import { GROUNDING_PROMPTS, REFLECTION_QUESTIONS } from "@/src/lib/smart-trading";

export type OpenBlockReason = "lock" | "strict" | "browser" | null;

export interface ImpulseBreakProps {
  seconds: number;
  breathing: boolean;
  prompts: boolean;
  rules: string[];
  siteLabel?: string;
  canOpenAnyway: boolean;
  blockReason?: OpenBlockReason;
  onReturn: () => void;
  onOpenAnyway?: () => void;
}

const PHASES = [
  { label: "Breathe in", to: 1.14, ms: 4000 },
  { label: "Hold", to: 1.14, ms: 1200 },
  { label: "Breathe out", to: 0.72, ms: 4000 },
  { label: "Hold", to: 0.72, ms: 1200 },
] as const;

function fmt(s: number): string {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export default function ImpulseBreak({
  seconds,
  breathing,
  prompts,
  rules,
  siteLabel,
  canOpenAnyway,
  blockReason = null,
  onReturn,
  onOpenAnyway,
}: ImpulseBreakProps) {
  const [remaining, setRemaining] = useState(Math.max(1, Math.floor(seconds)));
  const [done, setDone] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState(breathing ? PHASES[0].label : "Breathe");
  const [promptIdx, setPromptIdx] = useState(0);
  const scale = useRef(new Animated.Value(breathing ? 0.72 : 1)).current;
  const aliveRef = useRef(true);

  const question = useMemo(
    () => REFLECTION_QUESTIONS[Math.floor(Math.random() * REFLECTION_QUESTIONS.length)],
    [],
  );

  // Countdown
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          clearInterval(t);
          setDone(true);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [done]);

  // Breathing loop
  useEffect(() => {
    aliveRef.current = true;
    if (!breathing) return () => { aliveRef.current = false; };
    const run = (i: number) => {
      if (!aliveRef.current) return;
      const p = PHASES[i];
      setPhaseLabel(p.label);
      Animated.timing(scale, {
        toValue: p.to,
        duration: p.ms,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: Platform.OS !== "web",
      }).start(({ finished }) => {
        if (finished && aliveRef.current) run((i + 1) % PHASES.length);
      });
    };
    run(0);
    return () => { aliveRef.current = false; };
  }, [breathing, scale]);

  // Rotating grounding prompts
  useEffect(() => {
    if (!prompts) return;
    const t = setInterval(() => setPromptIdx((i) => (i + 1) % GROUNDING_PROMPTS.length), 6000);
    return () => clearInterval(t);
  }, [prompts]);

  return (
    <View style={styles.root} testID="impulse-break">
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>IMPULSE BREAK</Text>
        <Text style={styles.title}>Pause before you act</Text>
        {siteLabel ? (
          <Text style={styles.subtitle} testID="impulse-site">You tried to open {siteLabel}.</Text>
        ) : (
          <Text style={styles.subtitle}>Take a breath before you trade.</Text>
        )}

        {/* Breathing circle with the countdown in the center */}
        <View style={styles.ringWrap}>
          <Animated.View style={[styles.ringOuter, { transform: [{ scale }] }]} />
          <Animated.View style={[styles.ringMid, { transform: [{ scale }] }]} />
          <View style={styles.ringInner}>
            <Text style={styles.countdown} testID="impulse-countdown">{fmt(remaining)}</Text>
            <Text style={styles.phase}>{done ? "Done" : phaseLabel}</Text>
          </View>
        </View>

        {/* Reflection question */}
        <View style={styles.qCard} testID="impulse-question">
          <Ionicons name="help-circle-outline" size={18} color={colors.brand} />
          <Text style={styles.qText}>{question}</Text>
        </View>

        {/* Rotating grounding prompt */}
        {prompts && (
          <Text style={styles.prompt} testID="impulse-prompt">{GROUNDING_PROMPTS[promptIdx]}</Text>
        )}

        {/* The user's own rules */}
        {rules.length > 0 && (
          <View style={styles.rulesCard} testID="impulse-rules">
            <Text style={styles.rulesLabel}>YOUR RULES</Text>
            {rules.map((r, i) => (
              <View key={i} style={styles.ruleRow}>
                <Ionicons name="checkmark-circle" size={15} color={colors.brand} />
                <Text style={styles.ruleText}>{r}</Text>
              </View>
            ))}
          </View>
        )}

        {/* End actions */}
        {done ? (
          <View style={styles.actions}>
            <Pressable
              onPress={onReturn}
              style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
              testID="impulse-return"
            >
              <Ionicons name="shield-checkmark" size={18} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>I&apos;M GOOD — RETURN TO FOCUS</Text>
            </Pressable>

            {canOpenAnyway ? (
              <Pressable onPress={onOpenAnyway} style={styles.openAnywayBtn} testID="impulse-open-anyway">
                <Text style={styles.openAnywayText}>Open anyway</Text>
              </Pressable>
            ) : blockReason === "lock" ? (
              <Text style={styles.blockNote} testID="impulse-block-note">Your lock is active — the app stays sealed.</Text>
            ) : blockReason === "strict" ? (
              <Text style={styles.blockNote} testID="impulse-block-note">Strict Mode is on — no override.</Text>
            ) : blockReason === "browser" ? (
              <Text style={styles.blockNote} testID="impulse-block-note">The Safe Browser blocks trading sites by design.</Text>
            ) : null}
          </View>
        ) : (
          <Text style={styles.waitNote}>Sit with the pause. The button unlocks when the timer ends.</Text>
        )}

        <Text style={styles.disclaimer}>
          A moment to think clearly — not a guarantee against losses.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { alignItems: "center", paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.xxl },
  kicker: { color: colors.brand, fontSize: 11, fontWeight: "800", letterSpacing: 2.5, marginBottom: 6 },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: "800", textAlign: "center" },
  subtitle: { color: colors.textSecondary, fontSize: 14, textAlign: "center", marginTop: 6, marginBottom: space.lg },

  ringWrap: { width: 220, height: 220, alignItems: "center", justifyContent: "center", marginVertical: space.lg },
  ringOuter: {
    position: "absolute", width: 220, height: 220, borderRadius: 110,
    backgroundColor: colors.brandSoft, borderWidth: 1.5, borderColor: colors.borderActive,
  },
  ringMid: {
    position: "absolute", width: 170, height: 170, borderRadius: 85,
    backgroundColor: colors.brandDim, borderWidth: 2, borderColor: colors.brand,
  },
  ringInner: {
    width: 128, height: 128, borderRadius: 64, backgroundColor: colors.surface,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border,
  },
  countdown: { color: colors.textPrimary, fontSize: 34, fontWeight: "800", fontVariant: ["tabular-nums"] },
  phase: { color: colors.brand, fontSize: 13, fontWeight: "700", marginTop: 2 },

  qCard: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderActive,
    borderRadius: radii.md, padding: space.md, marginTop: space.sm, width: "100%",
  },
  qText: { flex: 1, color: colors.textPrimary, fontSize: 16, fontWeight: "700", lineHeight: 22 },

  prompt: { color: colors.textSecondary, fontSize: 14, textAlign: "center", marginTop: space.lg, fontStyle: "italic", minHeight: 20 },

  rulesCard: {
    width: "100%", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radii.md, padding: space.md, marginTop: space.lg, gap: 8,
  },
  rulesLabel: { color: colors.textTertiary, fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginBottom: 2 },
  ruleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  ruleText: { color: colors.textSecondary, fontSize: 13, flex: 1 },

  actions: { width: "100%", marginTop: space.xl, gap: space.sm },
  primaryBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: colors.brand, borderRadius: radii.pill, paddingVertical: 15, minHeight: 52,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800", letterSpacing: 0.5 },
  openAnywayBtn: { alignItems: "center", paddingVertical: 12, minHeight: 44, justifyContent: "center" },
  openAnywayText: { color: colors.textTertiary, fontSize: 13, fontWeight: "600", textDecorationLine: "underline" },
  blockNote: { color: colors.textTertiary, fontSize: 12.5, textAlign: "center", marginTop: 4 },
  waitNote: { color: colors.textTertiary, fontSize: 13, textAlign: "center", marginTop: space.xl },

  disclaimer: { color: colors.textTertiary, fontSize: 11.5, textAlign: "center", marginTop: space.xl, lineHeight: 17, maxWidth: 300 },
});
