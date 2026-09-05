// Suggestions & Feedback screen — lets guests + signed-in users tell us what
// works, what breaks, and what they'd like to see. Submissions land in the
// backend `feedback` collection for the Admin dashboard.
import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";

import { colors, radii, space, typography } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { getSession } from "@/src/lib/auth";
import { mixpanel } from "@/src/lib/mixpanel";

type Category = "suggestion" | "bug" | "praise" | "other";

interface Chip {
  key: Category;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const CATEGORIES: Chip[] = [
  { key: "suggestion", label: "Suggestion", icon: "bulb-outline" },
  { key: "bug", label: "Bug", icon: "bug-outline" },
  { key: "praise", label: "Praise", icon: "heart-outline" },
  { key: "other", label: "Other", icon: "chatbubble-ellipses-outline" },
];

const MAX_LEN = 4000;

export default function FeedbackScreen() {
  const router = useRouter();
  const [category, setCategory] = useState<Category>("suggestion");
  const [message, setMessage] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);

  useEffect(() => {
    mixpanel.track("feedback_screen_view");
    (async () => {
      try { setDeviceId(await getOrCreateDeviceId()); } catch { /* noop */ }
      // Pre-fill email if the user is signed in — saves them a step.
      try {
        const s = await getSession();
        if (s?.user?.email) setContactEmail(s.user.email);
      } catch { /* noop */ }
    })();
  }, []);

  const submit = useCallback(async () => {
    setError(null);
    const trimmed = message.trim();
    if (trimmed.length < 4) {
      setError("Please share a little more detail (at least a sentence).");
      return;
    }
    if (trimmed.length > MAX_LEN) {
      setError(`Message is too long (max ${MAX_LEN} characters).`);
      return;
    }
    const emailTrim = contactEmail.trim().toLowerCase();
    if (emailTrim && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailTrim)) {
      setError("Please enter a valid contact email or leave it blank.");
      return;
    }
    if (!deviceId) {
      setError("Device not ready. Please try again in a moment.");
      return;
    }

    setBusy(true);
    try {
      await api.submitFeedback({
        device_id: deviceId,
        category,
        message: trimmed,
        contact_email: emailTrim || null,
        app_version: Constants.expoConfig?.version ?? null,
        platform: Platform.OS,
      });
      mixpanel.track("feedback_submitted", {
        category,
        length: trimmed.length,
        has_contact_email: !!emailTrim,
      });
      Alert.alert(
        "Thank you! 🙏",
        "Your feedback has been received. We read every single one.",
        [{ text: "OK", onPress: () => router.back() }],
      );
    } catch (e: any) {
      const msg = e?.message || "Could not send feedback. Please try again.";
      setError(msg);
    } finally {
      setBusy(false);
    }
  }, [category, contactEmail, deviceId, message, router]);

  const remaining = MAX_LEN - message.length;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          testID="feedback-back-btn"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Feedback</Text>
        <View style={{ width: 36 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.intro}>
            What would make IronLock better for you? Bug reports, feature ideas,
            or just a &quot;this changed my life&quot; note — we&apos;d love to hear it.
          </Text>

          <Text style={styles.sectionLabel}>Category</Text>
          <View style={styles.chipRow}>
            {CATEGORIES.map((c) => {
              const active = c.key === category;
              return (
                <Pressable
                  key={c.key}
                  onPress={() => setCategory(c.key)}
                  style={({ pressed }) => [
                    styles.chip,
                    active && styles.chipActive,
                    pressed && { opacity: 0.85 },
                  ]}
                  testID={`feedback-cat-${c.key}`}
                >
                  <Ionicons
                    name={c.icon}
                    size={16}
                    color={active ? "#FFFFFF" : colors.textSecondary}
                  />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {c.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.sectionLabel}>Your message</Text>
          <TextInput
            value={message}
            onChangeText={(t) => { setMessage(t); if (error) setError(null); }}
            placeholder={
              category === "bug"
                ? "What happened? Steps to reproduce help us fix it fast."
                : category === "suggestion"
                ? "Describe your idea — what would it unlock for you?"
                : category === "praise"
                ? "Tell us what's working best for you."
                : "Share whatever's on your mind…"
            }
            placeholderTextColor={colors.textTertiary}
            multiline
            textAlignVertical="top"
            editable={!busy}
            style={styles.messageInput}
            maxLength={MAX_LEN}
            testID="feedback-message-input"
          />
          <Text style={styles.charCount}>
            {remaining < 100 ? `${remaining} characters left` : ""}
          </Text>

          <Text style={styles.sectionLabel}>Contact email (optional)</Text>
          <TextInput
            value={contactEmail}
            onChangeText={setContactEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.textTertiary}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            editable={!busy}
            style={styles.emailInput}
            testID="feedback-email-input"
          />
          <Text style={styles.hint}>
            Leave your email if you&apos;d like a reply. We never share it.
          </Text>

          {error && <Text style={styles.errorText}>{error}</Text>}

          <Pressable
            onPress={submit}
            disabled={busy || message.trim().length < 4}
            style={({ pressed }) => [
              styles.submitBtn,
              pressed && styles.submitBtnPressed,
              (busy || message.trim().length < 4) && { opacity: 0.5 },
            ]}
            testID="feedback-submit-btn"
          >
            {busy ? <ActivityIndicator color="#FFFFFF" /> : (
              <Text style={styles.submitBtnText}>Send Feedback</Text>
            )}
          </Pressable>

          <Text style={styles.footNote}>
            Anonymous submissions are welcome — we only stamp your random
            device ID so we can spot related reports.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radii.pill,
    alignItems: "center", justifyContent: "center",
  },
  headerTitle: {
    fontSize: 17, fontWeight: "700",
    color: colors.textPrimary, letterSpacing: -0.2,
  },
  body: {
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.xxl,
  },
  intro: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: space.lg,
  },
  sectionLabel: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: space.md,
    marginBottom: space.sm,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: space.sm,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 44,
  },
  chipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  chipText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.textSecondary,
  },
  chipTextActive: { color: "#FFFFFF" },
  messageInput: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    fontSize: 15,
    lineHeight: 22,
    color: colors.textPrimary,
    minHeight: 160,
  },
  charCount: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: "right",
    marginTop: 4,
    minHeight: 16,
  },
  emailInput: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: 14,
    fontSize: 15,
    color: colors.textPrimary,
    minHeight: 48,
  },
  hint: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 6,
    marginBottom: space.md,
  },
  errorText: {
    color: colors.nuclear,
    fontSize: 14,
    fontWeight: "600",
    marginVertical: space.sm,
    textAlign: "center",
  },
  submitBtn: {
    backgroundColor: colors.brand,
    borderRadius: radii.pill,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
    marginTop: space.md,
  },
  submitBtnPressed: { backgroundColor: "#1E63D6" },
  submitBtnText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  footNote: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: space.lg,
    lineHeight: 18,
  },
});
