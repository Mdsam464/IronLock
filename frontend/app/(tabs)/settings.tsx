import { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { storage } from "@/src/utils/storage";

export default function SettingsScreen() {
  const router = useRouter();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [premium, setPremium] = useState<{ active: boolean; tier: string | null; status?: string } | null>(null);
  const [email, setEmail] = useState("");
  const [linkedEmail, setLinkedEmail] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = await getOrCreateDeviceId();
    setDeviceId(id);
    try {
      const p = await api.premiumStatus(id);
      setPremium(p);
    } catch {}
    const stored = await storage.getItem("ironlock_linked_email", "");
    if (typeof stored === "string" && stored.includes("@")) setLinkedEmail(stored);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const linkEmail = async () => {
    if (!deviceId || !email.includes("@")) return;
    try {
      await api.linkAccount(deviceId, email);
      await storage.setItem("ironlock_linked_email", email);
      setLinkedEmail(email);
      setEmail("");
    } catch (e: any) {
      Alert.alert("Failed", e.message || "Could not link account");
    }
  };

  const requestDelete = () => {
    if (!deviceId) return;
    Alert.alert(
      "Delete all your data?",
      "This permanently erases your Device ID record, lock history, focus stats, whitelist, blocklist, and linked email from our servers. " +
        "Active Google Play subscriptions are NOT canceled — cancel them in Play Store → Subscriptions.\n\n" +
        "This action cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete Everything",
          style: "destructive",
          onPress: async () => {
            try {
              await api.deleteAccount(deviceId);
              // wipe local state too
              await storage.removeItem("ironlock_linked_email");
              await storage.removeItem("ironlock_onboarded");
              await storage.secureRemove("ironlock_device_id");
              Alert.alert(
                "Data deleted",
                "All your server data has been erased. The app will now reset.",
                [{ text: "OK", onPress: () => router.replace("/") }],
              );
            } catch (e: any) {
              Alert.alert("Failed", e?.message || "Could not delete. Email support@ironlock.app");
            }
          },
        },
      ],
    );
  };

  const Row = ({ icon, label, onPress, value, testID }: any) => (
    <Pressable style={styles.row} onPress={onPress} testID={testID}>
      <Ionicons name={icon} size={18} color={colors.textSecondary} />
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={{ flex: 1 }} />
      {value && <Text style={styles.rowValue}>{value}</Text>}
      <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.brand}>SETTINGS</Text>
        <Text style={styles.subtitle}>Configure IronLock</Text>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>PREMIUM</Text>
          <View style={styles.card}>
            <View style={styles.statusRow}>
              <View>
                <Text style={styles.statusTitle}>
                  {premium?.active
                    ? premium.tier === "lifetime"
                      ? "LIFETIME FREEDOM"
                      : premium.tier === "annual"
                      ? "ANNUAL MASTERY"
                      : "MONTHLY MOMENTUM"
                    : "FREE"}
                </Text>
                <Text style={styles.statusSub}>
                  {premium?.active ? "All features unlocked" : "Upgrade to remove limits"}
                </Text>
              </View>
              {!premium?.active && (
                <Pressable
                  style={styles.upgradeBtn}
                  onPress={() => router.push("/premium" as any)}
                  testID="upgrade-button"
                >
                  <Text style={styles.upgradeBtnText}>UPGRADE</Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>LOCK CONFIGURATION</Text>
          <View style={styles.card}>
            <Row icon="ban" label="Blocklist" onPress={() => router.push("/blocklist" as any)} testID="settings-blocklist" />
            <View style={styles.divider} />
            <Row icon="checkmark-circle" label="Whitelist (3 apps)" onPress={() => router.push("/whitelist" as any)} testID="settings-whitelist" />
            <View style={styles.divider} />
            <Row icon="shield-checkmark" label="Permissions center" onPress={() => router.push("/onboarding" as any)} testID="settings-permissions" />
            <View style={styles.divider} />
            <Row icon="eye" label="Preview lock screen" onPress={() => router.push("/lock-preview" as any)} testID="settings-preview" />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>ACCOUNT (OPTIONAL)</Text>
          <View style={styles.card}>
            {linkedEmail ? (
              <View style={{ padding: space.md }}>
                <Text style={styles.statusSub}>Linked email</Text>
                <Text style={styles.linkedEmail}>{linkedEmail}</Text>
                <Text style={styles.captionMono}>
                  Use this to restore premium on a new device.
                </Text>
              </View>
            ) : (
              <View style={{ padding: space.md, gap: space.sm }}>
                <Text style={styles.statusSub}>
                  Link an email so you can recover premium on another device.
                </Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={colors.textTertiary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  style={styles.input}
                  testID="email-input"
                />
                <Pressable
                  style={[styles.smallBtn, !email.includes("@") && { opacity: 0.5 }]}
                  onPress={linkEmail}
                  disabled={!email.includes("@")}
                  testID="link-email-button"
                >
                  <Text style={styles.smallBtnText}>LINK EMAIL</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>DEVICE</Text>
          <View style={styles.card}>
            <View style={{ padding: space.md }}>
              <Text style={styles.statusSub}>Device ID</Text>
              <Text style={styles.deviceId}>{deviceId}</Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>PRIVACY</Text>
          <View style={styles.card}>
            <Pressable
              style={styles.dangerRow}
              onPress={requestDelete}
              testID="delete-my-data-button"
            >
              <Ionicons name="trash" size={18} color={colors.nuclear} />
              <View style={{ flex: 1 }}>
                <Text style={styles.dangerLabel}>Delete my data</Text>
                <Text style={styles.dangerCaption}>
                  Permanently erase all data tied to this device from our servers.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
          </View>
        </View>

        <Text style={styles.footer}>IronLock · v1.0 · Stay the course.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: space.lg, paddingBottom: space.xxl },
  brand: { ...typography.label, color: colors.textPrimary, fontSize: 13, letterSpacing: 3 },
  subtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 4, marginBottom: space.lg },
  section: { marginBottom: space.md },
  sectionLabel: { ...typography.label, color: colors.textSecondary, marginBottom: space.sm },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    overflow: "hidden",
  },
  statusRow: {
    padding: space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusTitle: { color: colors.textPrimary, fontWeight: "800", letterSpacing: 1.5, fontSize: 14 },
  statusSub: { color: colors.textSecondary, fontSize: 12, marginTop: 4 },
  upgradeBtn: { backgroundColor: colors.brand, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.sm },
  upgradeBtnText: { color: colors.bg, fontWeight: "800", fontSize: 11, letterSpacing: 1.5 },
  row: { flexDirection: "row", alignItems: "center", padding: space.md, gap: space.sm },
  rowLabel: { color: colors.textPrimary, fontSize: 14 },
  rowValue: { color: colors.textSecondary, fontSize: 12, marginRight: 6 },
  divider: { height: 1, backgroundColor: colors.border },
  linkedEmail: { color: colors.brand, fontFamily: "monospace", marginTop: 4, fontSize: 13 },
  captionMono: { color: colors.textTertiary, fontSize: 11, marginTop: 6 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    padding: 12,
    borderRadius: radii.sm,
    fontFamily: "monospace",
    fontSize: 14,
  },
  smallBtn: { backgroundColor: colors.brand, paddingVertical: 12, alignItems: "center", borderRadius: radii.sm },
  smallBtnText: { color: colors.bg, fontWeight: "800", letterSpacing: 1.5, fontSize: 12 },
  deviceId: { color: colors.brand, fontFamily: "monospace", marginTop: 4, fontSize: 12 },
  dangerRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: space.md,
    gap: space.md,
  },
  dangerLabel: { color: colors.nuclear, fontWeight: "700", fontSize: 14 },
  dangerCaption: { color: colors.textSecondary, fontSize: 11, marginTop: 4 },
  footer: { ...typography.caption, color: colors.textTertiary, textAlign: "center", marginTop: space.xl },
});
