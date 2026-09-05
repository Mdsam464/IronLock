// Full IronLock privacy policy — renders the bundled markdown offline so
// users can review it without a network connection. Same content as the
// canonical /app/PRIVACY_POLICY.md at the repo root; keep in sync via the
// regen script.
import { useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Markdown from "react-native-markdown-display";

import { colors, radii, space, typography } from "@/src/lib/theme";
import { PRIVACY_POLICY_MD } from "@/src/lib/privacy-policy-content";
import { mixpanel } from "@/src/lib/mixpanel";

export default function PrivacyPolicyScreen() {
  const router = useRouter();

  // Memoize styles — react-native-markdown-display re-parses on every prop
  // change; giving it a stable style object keeps re-renders cheap.
  const mdStyles = useMemo(
    () =>
      StyleSheet.create({
        body: { color: colors.textPrimary, fontSize: 15, lineHeight: 22 },
        heading1: {
          color: colors.textPrimary,
          fontSize: 26,
          fontWeight: "800",
          marginTop: space.md,
          marginBottom: space.sm,
          letterSpacing: -0.4,
        },
        heading2: {
          color: colors.textPrimary,
          fontSize: 20,
          fontWeight: "700",
          marginTop: space.lg,
          marginBottom: space.sm,
        },
        heading3: {
          color: colors.textPrimary,
          fontSize: 16,
          fontWeight: "700",
          marginTop: space.md,
          marginBottom: 4,
        },
        strong: { fontWeight: "700", color: colors.textPrimary },
        em: { fontStyle: "italic", color: colors.textSecondary },
        paragraph: { marginBottom: space.sm, color: colors.textSecondary },
        list_item: { marginBottom: 4, color: colors.textSecondary },
        bullet_list: { marginBottom: space.sm },
        ordered_list: { marginBottom: space.sm },
        blockquote: {
          backgroundColor: colors.brandSoft,
          borderLeftWidth: 3,
          borderLeftColor: colors.brand,
          paddingLeft: space.md,
          paddingVertical: space.sm,
          marginVertical: space.sm,
          borderRadius: 6,
        },
        link: { color: colors.brand, textDecorationLine: "underline" },
        code_inline: {
          backgroundColor: colors.surface,
          color: colors.textPrimary,
          paddingHorizontal: 4,
          borderRadius: 3,
          fontFamily: typography.mono as unknown as string,
          fontSize: 13,
        },
        hr: { backgroundColor: colors.border, height: 1, marginVertical: space.md },
        // Tables — the markdown lib renders <View>s per cell; give them
        // a card-ish appearance so the yes/no matrix is readable.
        table: {
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 8,
          marginVertical: space.md,
        },
        thead: { backgroundColor: colors.surface },
        th: {
          padding: space.sm,
          fontWeight: "700",
          color: colors.textPrimary,
        },
        td: { padding: space.sm, color: colors.textSecondary },
        tr: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
      }),
    [],
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          testID="privacy-back-btn"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Privacy Policy</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator
        testID="privacy-policy-scroll"
      >
        <Markdown
          style={mdStyles}
          onLinkPress={(url) => {
            try {
              mixpanel.track("privacy_policy_link", { url });
              Linking.openURL(url);
            } catch { /* noop */ }
            return false; // prevent default in-app WebView (we handled it)
          }}
        >
          {PRIVACY_POLICY_MD}
        </Markdown>
      </ScrollView>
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
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  body: {
    paddingHorizontal: space.lg,
    paddingBottom: space.xl,
  },
});
