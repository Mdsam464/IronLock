// Admin dashboard — one-tap force-update control panel.
//
// Access model:
//   * Only reachable via /admin route from the Settings screen
//   * Settings only renders the "Admin" row when /api/admin/whoami returns
//     is_admin=true (allowlist by email in ADMIN_EMAILS env var)
//   * The backend re-verifies every request — the frontend gate is UX only
//
// UX:
//   * Two blocks (Android + iOS). Each has min/latest version fields, an
//     optional custom message, and an optional custom update URL.
//   * "Save & broadcast" pushes the config. All devices pick it up within
//     30 min (or immediately on next foreground/cold-start).
//   * Quick actions at the bottom for the two most common flows:
//       - Force-update everyone on 1.0.x → 1.1.0
//       - Soft-nudge only
//       - Clear/reset the gate (deactivate)

import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Pressable,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { mixpanel } from "@/src/lib/mixpanel";

type PlatformConfig = {
  min_version: string;
  latest_version: string;
  update_url: string | null;
  message: string | null;
};

type FullConfig = {
  android: PlatformConfig;
  ios: PlatformConfig;
  updated_at?: string;
  updated_by?: string;
};

const EMPTY_CONFIG: FullConfig = {
  android: { min_version: "1.0.0", latest_version: "1.0.0", update_url: null, message: null },
  ios: { min_version: "1.0.0", latest_version: "1.0.0", update_url: null, message: null },
};

export default function AdminScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [config, setConfig] = useState<FullConfig>(EMPTY_CONFIG);

  // ---- Load current config + verify admin -------------------------------
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const who = await api.adminWhoami();
      setAuthorized(who.is_admin);
      setAdminEmail(who.email);
      if (!who.is_admin) return;
      const cfg = await api.adminGetVersionGate();
      setConfig(cfg);
    } catch (e: any) {
      setAuthorized(false);
      Alert.alert("Not authorized", e?.message || "Only admins can access this screen.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // ---- Field updater helpers -------------------------------------------
  const updateField = (
    platform: "android" | "ios",
    key: keyof PlatformConfig,
    value: string | null,
  ) => {
    setConfig((c) => ({
      ...c,
      [platform]: { ...c[platform], [key]: value },
    }));
  };

  // ---- Save -------------------------------------------------------------
  const save = useCallback(async () => {
    setSaving(true);
    try {
      const payload = {
        android_min_version: config.android.min_version,
        android_latest_version: config.android.latest_version,
        android_update_url: config.android.update_url,
        android_message: config.android.message,
        ios_min_version: config.ios.min_version,
        ios_latest_version: config.ios.latest_version,
        ios_update_url: config.ios.update_url,
        ios_message: config.ios.message,
      };
      const res = await api.adminSetVersionGate(payload);
      mixpanel.track("admin_version_gate_saved", {
        android_min: config.android.min_version,
        android_latest: config.android.latest_version,
      });
      Alert.alert(
        "Broadcast sent",
        `Config saved by ${res.updated_by}.\n\nAll devices will pick it up within 30 minutes, or immediately on their next foreground / cold-start.`,
      );
    } catch (e: any) {
      Alert.alert("Save failed", e?.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  }, [config]);

  // ---- Quick actions ----------------------------------------------------
  const confirmDestructive = (title: string, msg: string, action: () => void) => {
    Alert.alert(title, msg, [
      { text: "Cancel", style: "cancel" },
      { text: "Confirm", style: "destructive", onPress: action },
    ]);
  };

  const quickBlockBelow = () => {
    const target = config.android.latest_version || "1.0.0";
    confirmDestructive(
      "Force update everyone below latest",
      `All devices running below v${target} will be HARD BLOCKED. They must update or close the app.\n\nProceed?`,
      () => {
        setConfig((c) => ({
          ...c,
          android: { ...c.android, min_version: target },
          ios: { ...c.ios, min_version: target },
        }));
      },
    );
  };

  const quickSoftNudge = () => {
    const latest = config.android.latest_version || "1.0.0";
    setConfig((c) => ({
      ...c,
      android: { ...c.android, min_version: "1.0.0", latest_version: latest },
      ios: { ...c.ios, min_version: "1.0.0", latest_version: latest },
    }));
  };

  const quickReset = () => {
    confirmDestructive(
      "Reset gate",
      "This will set both platforms back to a no-op (min & latest = 1.0.0). All popups disappear.\n\nProceed?",
      () => {
        setConfig((c) => ({
          android: { ...c.android, min_version: "1.0.0", latest_version: "1.0.0", message: null },
          ios: { ...c.ios, min_version: "1.0.0", latest_version: "1.0.0", message: null },
        }));
      },
    );
  };

  // ---- UI ---------------------------------------------------------------
  if (loading) {
    return (
      <SafeAreaView style={styles.root}>
        <Stack.Screen options={{ headerShown: false }} />
        <ActivityIndicator color={colors.brand} style={{ flex: 1 }} />
      </SafeAreaView>
    );
  }

  if (authorized === false) {
    return (
      <SafeAreaView style={styles.root}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.deniedWrap}>
          <Ionicons name="lock-closed" size={40} color={colors.textTertiary} />
          <Text style={styles.deniedTitle}>Admin only</Text>
          <Text style={styles.deniedMsg}>
            You need to be signed in with an admin account to see this page.
          </Text>
          <Pressable style={styles.backBtn} onPress={() => router.back()}>
            <Text style={styles.backBtnText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={16}>
            <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Admin · Force Update</Text>
          <View style={{ width: 26 }} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.banner}>
            <Ionicons name="shield-checkmark" size={16} color={colors.brand} />
            <Text style={styles.bannerText}>
              Signed in as {adminEmail || "admin"}
            </Text>
          </View>

          {config.updated_by && (
            <Text style={styles.metaLine}>
              Last updated by {config.updated_by}
              {config.updated_at ? ` · ${new Date(config.updated_at).toLocaleString()}` : ""}
            </Text>
          )}

          <PlatformBlock
            title="Android"
            icon="logo-android"
            data={config.android}
            onChange={(key, value) => updateField("android", key, value)}
          />
          <PlatformBlock
            title="iOS"
            icon="logo-apple"
            data={config.ios}
            onChange={(key, value) => updateField("ios", key, value)}
          />

          <Text style={styles.sectionLabel}>QUICK ACTIONS</Text>
          <View style={styles.quickRow}>
            <Pressable style={styles.quickBtn} onPress={quickSoftNudge}>
              <Ionicons name="notifications" size={18} color={colors.brand} />
              <Text style={styles.quickBtnText}>Soft nudge only</Text>
            </Pressable>
            <Pressable style={styles.quickBtn} onPress={quickBlockBelow}>
              <Ionicons name="warning" size={18} color={colors.nuclear} />
              <Text style={[styles.quickBtnText, { color: colors.nuclear }]}>Hard block below latest</Text>
            </Pressable>
            <Pressable style={styles.quickBtn} onPress={quickReset}>
              <Ionicons name="refresh" size={18} color={colors.textSecondary} />
              <Text style={styles.quickBtnText}>Reset gate</Text>
            </Pressable>
          </View>

          <Text style={styles.hint}>
            {"Devices pick up the new config within 30 min or on next foreground / cold-start.\n\nRule: current_version < min_version → BLOCKED. current_version < latest_version → soft nudge. Otherwise → no popup."}
          </Text>

          <Pressable
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={save}
            disabled={saving}
            testID="admin-save-broadcast"
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveBtnText}>Save & broadcast</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ---- One platform block (Android / iOS) --------------------------------
function PlatformBlock({
  title,
  icon,
  data,
  onChange,
}: {
  title: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  data: PlatformConfig;
  onChange: (key: keyof PlatformConfig, value: string | null) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Ionicons name={icon} size={20} color={colors.brand} />
        <Text style={styles.cardTitle}>{title}</Text>
      </View>

      <Text style={styles.fieldLabel}>Min version (BLOCK below)</Text>
      <TextInput
        style={styles.input}
        value={data.min_version}
        onChangeText={(t) => onChange("min_version", t)}
        placeholder="1.0.0"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <Text style={styles.fieldLabel}>Latest version (NUDGE below)</Text>
      <TextInput
        style={styles.input}
        value={data.latest_version}
        onChangeText={(t) => onChange("latest_version", t)}
        placeholder="1.0.0"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <Text style={styles.fieldLabel}>Custom message (optional)</Text>
      <TextInput
        style={[styles.input, { minHeight: 60, textAlignVertical: "top" }]}
        value={data.message || ""}
        onChangeText={(t) => onChange("message", t.length ? t : null)}
        placeholder="Shown inside the update popup."
        placeholderTextColor={colors.textTertiary}
        multiline
      />

      <Text style={styles.fieldLabel}>Custom update URL (optional)</Text>
      <TextInput
        style={styles.input}
        value={data.update_url || ""}
        onChangeText={(t) => onChange("update_url", t.length ? t : null)}
        placeholder="Leave empty for default store link"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: { ...typography.h2, color: colors.textPrimary, fontSize: 18 },
  body: { padding: space.lg, paddingBottom: space.xxl },

  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: space.md,
    backgroundColor: colors.brandSoft,
    borderRadius: radii.md,
    marginBottom: space.md,
  },
  bannerText: { color: colors.textSecondary, fontSize: 13 },
  metaLine: {
    color: colors.textTertiary,
    fontSize: 12,
    marginBottom: space.md,
    fontFamily: "monospace",
  },

  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: space.md,
    marginBottom: space.md,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: space.md,
  },
  cardTitle: { ...typography.h2, color: colors.textPrimary, fontSize: 18 },

  fieldLabel: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: space.sm,
    marginBottom: space.xs,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 15,
  },

  sectionLabel: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: space.md,
    marginBottom: space.sm,
  },
  quickRow: { gap: space.sm },
  quickBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: space.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  quickBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },

  hint: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: space.md,
    marginBottom: space.lg,
  },

  saveBtn: {
    backgroundColor: colors.brand,
    paddingVertical: 16,
    borderRadius: radii.md,
    alignItems: "center",
  },
  saveBtnText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.3,
  },

  deniedWrap: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: space.xl,
  },
  deniedTitle: { ...typography.h1, color: colors.textPrimary, marginTop: space.md },
  deniedMsg: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: space.sm,
  },
  backBtn: {
    marginTop: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
});
