import { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";

const ESSENTIAL_APPS = [
  { pkg: "com.android.dialer", name: "Phone", icon: "call" as const },
  { pkg: "com.whatsapp", name: "WhatsApp", icon: "logo-whatsapp" as const },
  { pkg: "com.google.android.apps.maps", name: "Google Maps", icon: "map" as const },
  { pkg: "com.google.android.gm", name: "Gmail", icon: "mail" as const },
  { pkg: "com.android.contacts", name: "Contacts", icon: "people" as const },
  { pkg: "com.android.calendar", name: "Calendar", icon: "calendar" as const },
  { pkg: "com.google.android.apps.messaging", name: "Messages", icon: "chatbubble" as const },
  { pkg: "com.uber.android", name: "Uber", icon: "car" as const },
  { pkg: "com.spotify.music", name: "Spotify", icon: "musical-notes" as const },
  { pkg: "com.android.camera", name: "Camera", icon: "camera" as const },
];

const MAX_WHITELIST = 3;

export default function WhitelistScreen() {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const id = await getOrCreateDeviceId();
      try {
        const w = await api.getWhitelist(id);
        setSelected(w.packages || []);
      } catch {}
    })();
  }, []);

  const toggle = (pkg: string) => {
    setSelected((s) => {
      if (s.includes(pkg)) return s.filter((p) => p !== pkg);
      if (s.length >= MAX_WHITELIST) {
        Alert.alert("Limit Reached", `Whitelist allows max ${MAX_WHITELIST} apps.`);
        return s;
      }
      return [...s, pkg];
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const id = await getOrCreateDeviceId();
      await api.setWhitelist(id, selected);
      Alert.alert("Saved", `${selected.length} app${selected.length === 1 ? "" : "s"} whitelisted.`);
      router.back();
    } catch (e: any) {
      Alert.alert("Error", e.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable hitSlop={16} onPress={() => router.back()} testID="whitelist-back">
            <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>WHITELIST</Text>
          <Text style={styles.counter} testID="whitelist-counter">
            {selected.length}/{MAX_WHITELIST}
          </Text>
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.callout}>
            <Ionicons name="information-circle" size={16} color={colors.brand} />
            <Text style={styles.calloutText}>
              Pick up to {MAX_WHITELIST} essential apps that will NEVER be blocked,
              even during a Nuclear lock. Choose wisely — you can&apos;t change this mid-lock.
            </Text>
          </View>

          {ESSENTIAL_APPS.map((a) => {
            const on = selected.includes(a.pkg);
            return (
              <Pressable
                key={a.pkg}
                style={[styles.appCard, on && styles.appCardActive]}
                onPress={() => toggle(a.pkg)}
                testID={`whitelist-app-${a.pkg}`}
              >
                <View style={styles.appIcon}>
                  <Ionicons name={a.icon} size={20} color={on ? colors.brand : colors.textSecondary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.appName}>{a.name}</Text>
                  <Text style={styles.appPkg}>{a.pkg}</Text>
                </View>
                <View style={[styles.checkBox, on && styles.checkBoxOn]}>
                  {on && <Ionicons name="checkmark" size={14} color={colors.bg} />}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            style={styles.saveBtn}
            onPress={save}
            disabled={saving}
            testID="save-whitelist"
          >
            <Text style={styles.saveBtnText}>{saving ? "SAVING…" : "SAVE WHITELIST"}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { ...typography.label, color: colors.textPrimary, letterSpacing: 3 },
  counter: { ...typography.label, color: colors.brand, fontFamily: "monospace" },
  scroll: { padding: space.lg },
  callout: {
    flexDirection: "row",
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    padding: space.md,
    borderRadius: radii.sm,
    gap: 10,
    marginBottom: space.lg,
  },
  calloutText: { color: colors.textSecondary, flex: 1, fontSize: 12, lineHeight: 18 },
  appCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    borderRadius: radii.sm,
    marginBottom: space.sm,
    gap: space.md,
  },
  appCardActive: { borderColor: colors.brand },
  appIcon: {
    width: 36,
    height: 36,
    backgroundColor: colors.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 4,
  },
  appName: { color: colors.textPrimary, fontWeight: "700", fontSize: 14 },
  appPkg: { color: colors.textTertiary, fontSize: 10, fontFamily: "monospace", marginTop: 2 },
  checkBox: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: colors.textTertiary,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 3,
  },
  checkBoxOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  footer: { padding: space.lg, borderTopWidth: 1, borderTopColor: colors.border },
  saveBtn: { backgroundColor: colors.brand, paddingVertical: 16, borderRadius: radii.pill, alignItems: "center" },
  saveBtnText: { color: colors.bg, fontWeight: "800", letterSpacing: 2, fontSize: 13 },
});
