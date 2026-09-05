import { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";

type Preset = Record<string, { package?: string; name?: string; domain?: string }[]>;

const CATEGORY_LABELS: Record<string, string> = {
  social_media: "Social Media",
  adult: "Adult Content",
  gambling: "Gambling",
  trading: "Trading Apps",
};

export default function BlocklistScreen() {
  const router = useRouter();
  const [preset, setPreset] = useState<Preset>({});
  const [selectedCats, setSelectedCats] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const id = await getOrCreateDeviceId();
      const [p, b] = await Promise.all([api.presetBlocklist(), api.getBlocklist(id)]);
      setPreset(p);
      setSelectedCats(b.categories || []);
    })();
  }, []);

  const toggleCat = (cat: string) => {
    setSelectedCats((s) => (s.includes(cat) ? s.filter((c) => c !== cat) : [...s, cat]));
  };

  const save = async () => {
    setSaving(true);
    try {
      const id = await getOrCreateDeviceId();
      await api.setBlocklist(id, selectedCats, []);
      Alert.alert("Saved", "Default blocklist updated.");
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
          <Pressable hitSlop={16} onPress={() => router.back()} testID="blocklist-back">
            <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>BLOCKLIST</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.sub}>
            Choose which categories to block by default when starting a lock.
          </Text>

          {Object.keys(preset).map((cat) => {
            const items = preset[cat];
            const on = selectedCats.includes(cat);
            return (
              <Pressable
                key={cat}
                style={[styles.catCard, on && styles.catCardActive]}
                onPress={() => toggleCat(cat)}
                testID={`blocklist-category-${cat}`}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.catLabel}>{CATEGORY_LABELS[cat] || cat}</Text>
                  <Text style={styles.catCount}>
                    {items.length}{" "}
                    {cat === "social_media" || cat === "trading" ? "apps" : "domains"} included
                  </Text>
                  <Text style={styles.catPreview} numberOfLines={1}>
                    {items
                      .slice(0, 4)
                      .map((i) => i.name || i.domain)
                      .join(" · ")}
                    {items.length > 4 ? " · …" : ""}
                  </Text>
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
            testID="save-blocklist"
          >
            <Text style={styles.saveBtnText}>{saving ? "SAVING…" : "SAVE BLOCKLIST"}</Text>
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
  scroll: { padding: space.lg, paddingBottom: space.xl },
  sub: { color: colors.textSecondary, fontSize: 13, marginBottom: space.lg, lineHeight: 19 },
  catCard: {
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
  catCardActive: { borderColor: colors.brand },
  catLabel: { color: colors.textPrimary, fontWeight: "700", fontSize: 15 },
  catCount: { color: colors.brand, fontSize: 11, marginTop: 4, letterSpacing: 1 },
  catPreview: { color: colors.textTertiary, fontSize: 11, marginTop: 6 },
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
