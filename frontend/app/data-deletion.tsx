// Public data-deletion request page (Google Play compliance).
// Accessible at https://<your-domain>/data-deletion via Expo Web.
// This page is rendered for users who already uninstalled the app.
import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack } from "expo-router";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { SUPPORT_EMAIL } from "@/src/lib/support";

export default function DataDeletionPage() {
  const [email, setEmail] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const submit = async () => {
    setStatus(null);
    if (!email && !deviceId) {
      setStatus({ ok: false, msg: "Please provide either an email or a Device ID." });
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.webDeleteRequest({
        email: email.trim() || undefined,
        device_id: deviceId.trim() || undefined,
        note: note.trim() || undefined,
      });
      setStatus({ ok: true, msg: res.message });
      setEmail(""); setDeviceId(""); setNote("");
    } catch (e: any) {
      setStatus({ ok: false, msg: e?.message || "Something went wrong." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: "Data Deletion · IronLock" }} />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.brand}>IRONLOCK</Text>
          <Text style={styles.h1}>Request data deletion</Text>
          <Text style={styles.body}>
            Use this form to request deletion of all data IronLock has stored for your
            installation. Your request will be processed within 30 days. You will receive
            a confirmation email once deletion is complete.
          </Text>

          <View style={styles.card}>
            <Text style={styles.label}>Email (if you linked one in the app)</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              style={styles.input}
              testID="deletion-email"
            />

            <Text style={styles.label}>Device ID (Settings → Device in IronLock app)</Text>
            <TextInput
              value={deviceId}
              onChangeText={setDeviceId}
              placeholder="e.g. fec7f8c8-a3a4-4e25-86d4-4749f26e0daa"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              testID="deletion-device-id"
            />

            <Text style={styles.label}>Reason (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Anything you want us to know..."
              placeholderTextColor={colors.textTertiary}
              multiline
              numberOfLines={3}
              style={[styles.input, styles.textarea]}
              testID="deletion-note"
            />

            <Pressable
              style={[styles.btn, submitting && { opacity: 0.5 }]}
              onPress={submit}
              disabled={submitting}
              testID="submit-deletion-request"
            >
              <Text style={styles.btnText}>
                {submitting ? "SENDING…" : "SUBMIT DELETION REQUEST"}
              </Text>
            </Pressable>

            {status && (
              <View
                style={[styles.statusBox, status.ok ? styles.statusOk : styles.statusErr]}
                testID="deletion-status"
              >
                <Text style={[styles.statusText, status.ok ? styles.statusOkText : styles.statusErrText]}>
                  {status.msg}
                </Text>
              </View>
            )}
          </View>

          <Text style={styles.h2}>WHAT GETS DELETED</Text>
          <View style={styles.list}>
            {[
              "Your anonymous Device ID record",
              "All lock session history (active and completed)",
              "Focus statistics (total time, sessions, streaks)",
              "Whitelist and blocklist configurations",
              "Linked email address (if any)",
              "Premium status record on our server",
            ].map((item) => (
              <View key={item} style={styles.listRow}>
                <Text style={styles.listBullet}>·</Text>
                <Text style={styles.listText}>{item}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.muted}>
            Active Google Play subscriptions are managed by Google. To cancel a subscription,
            open Play Store → Subscriptions → IronLock → Cancel. We cannot cancel Play Store
            subscriptions on your behalf.
          </Text>

          <Text style={styles.muted}>
            If you still have IronLock installed, you can also delete data from inside the
            app: Settings → Delete my data. This page is for users who have already
            uninstalled.
          </Text>

          <Text style={[styles.muted, { marginTop: space.xl }]}>
            Questions? Email {SUPPORT_EMAIL}
          </Text>
        </ScrollView>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: {
    padding: space.lg,
    paddingBottom: space.xxl,
    maxWidth: 600,
    width: "100%",
    alignSelf: "center",
  },
  brand: { ...typography.label, color: colors.brand, fontSize: 13, letterSpacing: 3 },
  h1: { ...typography.h1, color: colors.textPrimary, marginTop: 8, marginBottom: space.sm },
  h2: { ...typography.label, color: colors.textSecondary, marginTop: space.xl, marginBottom: space.sm },
  body: { ...typography.body, color: colors.textSecondary, marginBottom: space.lg },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    borderRadius: radii.sm,
  },
  label: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: space.md,
    marginBottom: 6,
    fontSize: 10,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    padding: 12,
    borderRadius: radii.sm,
    fontFamily: Platform.OS === "web" ? "monospace" : "monospace",
    fontSize: 14,
  },
  textarea: { minHeight: 80, textAlignVertical: "top" },
  btn: {
    backgroundColor: colors.brand,
    paddingVertical: 16,
    alignItems: "center",
    borderRadius: radii.sm,
    marginTop: space.lg,
  },
  btnText: { color: colors.bg, fontWeight: "800", letterSpacing: 1.5, fontSize: 13 },
  statusBox: {
    marginTop: space.md,
    padding: space.md,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  statusOk: { backgroundColor: colors.safeDim, borderColor: "rgba(74,222,128,0.4)" },
  statusErr: { backgroundColor: colors.nuclearDim, borderColor: "rgba(255,51,51,0.4)" },
  statusText: { fontSize: 13, lineHeight: 19 },
  statusOkText: { color: colors.safe },
  statusErrText: { color: colors.nuclear },
  list: { marginBottom: space.lg },
  listRow: { flexDirection: "row", gap: 10, marginBottom: 8 },
  listBullet: { color: colors.brand, fontWeight: "800", fontSize: 16 },
  listText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, flex: 1 },
  muted: { color: colors.textTertiary, fontSize: 12, lineHeight: 18, marginTop: space.md },
});
