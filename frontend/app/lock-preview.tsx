import { useEffect, useState } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space } from "@/src/lib/theme";
import { api } from "@/src/lib/api";

// Preview of the overlay shown when a blocked app is opened.
// In production builds, this is shown by the AccessibilityService.
export default function LockPreview() {
  const router = useRouter();
  const [quote, setQuote] = useState("Stay the course. The lock holds. So do you.");

  useEffect(() => {
    api.randomQuote().then((r) => r.quote && setQuote(r.quote)).catch(() => {});
  }, []);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <View style={styles.previewLabel}>
          <Ionicons name="eye" size={12} color={colors.brand} />
          <Text style={styles.previewLabelText}>PREVIEW · LOCK SCREEN OVERLAY</Text>
          <Pressable onPress={() => router.back()} hitSlop={10} testID="preview-close">
            <Ionicons name="close" size={16} color={colors.textSecondary} />
          </Pressable>
        </View>

        <View style={styles.center}>
          <View style={styles.lockMark}>
            <Ionicons name="lock-closed" size={48} color={colors.brand} />
          </View>
          <Text style={styles.title}>VAULT IS SEALED</Text>
          <Text style={styles.subtitle}>
            You committed to this. Return when the timer expires.
          </Text>

          <View style={styles.quoteWrap}>
            <Text style={styles.quote} testID="preview-quote">{quote}</Text>
          </View>

          <View style={styles.footerStrip}>
            <Ionicons name="shield-checkmark" size={12} color={colors.safe} />
            <Text style={styles.footerStripText}>SERVER-SYNCED · CLOCK-PROOF</Text>
          </View>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#020202" },
  previewLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: colors.brandSoft,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderActive,
  },
  previewLabelText: { ...typography.label, color: colors.brand, fontSize: 9, flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl },
  lockMark: {
    width: 88,
    height: 88,
    borderWidth: 1.5,
    borderColor: colors.borderActive,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.lg,
    borderRadius: 4,
  },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: colors.textPrimary,
    letterSpacing: 2,
    marginBottom: space.sm,
  },
  subtitle: {
    color: colors.textSecondary,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 22,
    maxWidth: 280,
    marginBottom: space.xxl,
  },
  quoteWrap: {
    borderLeftWidth: 2,
    borderLeftColor: colors.brand,
    paddingLeft: space.md,
    maxWidth: 320,
  },
  quote: {
    color: colors.textPrimary,
    fontSize: 16,
    fontStyle: "italic",
    lineHeight: 26,
  },
  footerStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: space.xxl,
  },
  footerStripText: { ...typography.label, color: colors.safe, fontSize: 9, fontFamily: "monospace" },
});
