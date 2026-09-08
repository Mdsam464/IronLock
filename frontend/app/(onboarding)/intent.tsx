// Onboarding Step 0 — WHY are you here?
// Branches the funnel three ways: trading-focused, productivity-focused,
// or a hybrid path that runs both. The user's choice is persisted so
// downstream screens (and later, home-screen CTAs) can adapt copy.
import { useEffect } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { OnboardingShell } from "@/src/components/onboarding/OnboardingShell";
import { colors, radii, space, typography } from "@/src/lib/theme";
import {
  saveOnboarding,
  skipToPaywall,
  type UserIntent,
} from "@/src/lib/onboarding-store";
import { analytics } from "@/src/lib/analytics";
import { mixpanel } from "@/src/lib/mixpanel";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import native from "@/src/lib/native-bridge";

// AsyncStorage guard so `onboarding_started` fires ONCE per install, not
// every time the user re-lands on the intent screen (e.g. hitting Back
// from a downstream step). Mixpanel funnels rely on this being a
// one-shot signal, otherwise the "started → completed" ratio breaks.
const ONBOARDING_STARTED_FLAG = "ironlock.onboarding_started_fired";

// Total steps advertised on the progress bar. When intent = "both" the
// user technically walks through more screens (trader + productivity),
// but exposing that up-front makes the bar feel un-completable, so we
// keep the visible total lean and let the bar catch up on each screen.
const TOTAL = 4;

interface Option {
  key: UserIntent;
  title: string;
  desc: string;
  icon: keyof typeof import("@expo/vector-icons").Ionicons.glyphMap;
  next: string;
}

const OPTIONS: Option[] = [
  {
    key: "trading",
    title: "For trading",
    desc: "Beat FOMO, revenge-trading & overtrading. Seal your broker apps outside market hours.",
    icon: "trending-up-outline",
    next: "/(onboarding)/trader-1",
  },
  {
    key: "productivity",
    title: "For productivity",
    desc: "Reclaim screen time. Block distracting apps so you can focus on work, study, or family.",
    icon: "briefcase-outline",
    next: "/(onboarding)/welcome",
  },
  {
    key: "both",
    title: "For both",
    desc: "You trade AND want deep-work focus. We'll cover trading discipline first, then productivity.",
    icon: "layers-outline",
    next: "/(onboarding)/trader-1",
  },
];

export default function IntentScreen() {
  const router = useRouter();

  // Fire `onboarding_started` ONCE per install. This is the funnel-top
  // event — without it, Mixpanel funnels can't compute a real
  // started→completed conversion rate (previously only step-level events
  // fired, which underweights users who bounce before picking an intent).
  useEffect(() => {
    (async () => {
      try {
        const already = await AsyncStorage.getItem(ONBOARDING_STARTED_FLAG);
        if (already === "1") return;
        // Fire to BOTH Firebase (via analytics.logEvent) and Mixpanel.
        // The wrapper already mirrors to Mixpanel, so a single call is
        // enough — but we also send a Mixpanel-only `Onboarding Started`
        // in Title Case because Mixpanel's built-in funnel templates
        // frequently key on that exact spelling.
        analytics.logEvent("onboarding_started", {
          entry_screen: "intent",
          total_visible_steps: TOTAL,
        });
        try {
          mixpanel.track("Onboarding Started", {
            entry_screen: "intent",
            total_visible_steps: TOTAL,
          });
          mixpanel.flush();
        } catch { /* noop */ }
        await AsyncStorage.setItem(ONBOARDING_STARTED_FLAG, "1");
      } catch { /* non-fatal — analytics must never break the UI */ }
    })();
  }, []);

  const choose = async (opt: Option) => {
    try {
      await saveOnboarding({ intent: opt.key });
      analytics.logEvent("onboarding_intent_selected", { intent: opt.key });
      // Grant the first-timer full-premium trial the moment intent is
      // picked. Idempotent server-side — a returning user (or someone
      // who already has a paid entitlement) is a no-op here.
      // The install fingerprint (hashed ANDROID_ID) survives reinstall,
      // so the backend can refuse a second trial to the same device.
      try {
        const deviceId = await getOrCreateDeviceId();
        let fingerprint: string | null = null;
        try {
          fingerprint = await native.getInstallFingerprint();
        } catch { /* non-native / preview — send null */ }
        const trialRes = await api.trialStart(deviceId, opt.key, fingerprint);
        // Enhanced trial_started event — carries the props we need to
        // segment the funnel in GA4 + Mixpanel (fingerprint-backed vs
        // preview, days granted, source screen).
        analytics.logEvent("trial_started", {
          intent: opt.key,
          days_granted: 30,
          has_fingerprint: !!fingerprint,
          source_screen: "intent",
          created: !!trialRes?.created,
          fingerprint_reused: !!trialRes?.fingerprint_reused,
        });
      } catch { /* trial grant is best-effort; failure just means user
                    stays on free tier, which is safe. */ }
    } catch { /* non-fatal */ }
    router.push(opt.next as any);
  };

  return (
    <OnboardingShell
      step={1}
      totalSteps={TOTAL}
      showSkip
      onSkip={() => skipToPaywall(router)}
    >
      <View style={styles.header}>
        <Text style={styles.title}>What brings you here?</Text>
        <Text style={styles.subtitle}>
          Pick one — we&apos;ll tailor the next 60 seconds to what matters most.
        </Text>
      </View>

      <View style={styles.list}>
        {OPTIONS.map((opt) => (
          <Pressable
            key={opt.key}
            onPress={() => choose(opt)}
            style={({ pressed }) => [
              styles.card,
              pressed && styles.cardPressed,
            ]}
            testID={`intent-${opt.key}`}
          >
            <View style={styles.iconWrap}>
              <Ionicons name={opt.icon} size={24} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{opt.title}</Text>
              <Text style={styles.cardDesc}>{opt.desc}</Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.textSecondary}
            />
          </Pressable>
        ))}
      </View>

      <Text style={styles.footNote}>
        You can change this later in Settings. Every step is skippable.
      </Text>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  header: {
    marginBottom: space.xl,
    marginTop: space.md,
  },
  title: {
    ...typography.h1,
    color: colors.textPrimary,
    marginBottom: space.sm,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  list: { gap: space.md, marginBottom: space.lg },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    minHeight: 84,
  },
  cardPressed: {
    borderColor: colors.brand,
    backgroundColor: colors.brandDim,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: colors.brandDim,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: "700",
    marginBottom: 2,
  },
  cardDesc: {
    ...typography.caption,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  footNote: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: space.lg,
  },
});
