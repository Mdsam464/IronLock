// Full IronLock Terms of Service — renders the bundled markdown offline so
// users can review it without a network connection. Same content as the
// canonical /app/TERMS_OF_SERVICE.md and the hosted version at
// https://sites.google.com/view/termsofservice-touchstonelabs/home.
import { useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Markdown from "react-native-markdown-display";

import { colors, radii, space, typography } from "@/src/lib/theme";
import { TERMS_OF_SERVICE_MD } from "@/src/lib/terms-content";
import { mixpanel } from "@/src/lib/mixpanel";

export default function TermsOfServiceScreen() {
  const router = useRouter();

  const mdStyles = useMemo(
    () =>
      StyleSheet.create({
        body: { color: colors.textPrimary, fontSize: 15, lineHeight: 22 },
        heading1: { color: colors.textPrimary, fontSize: 26, fontWeight: "800", marginTop: space.md, marginBottom: space.sm, letterSpacing: -0.4 },
        heading2: { color: colors.textPrimary, fontSize: 20, fontWeight: "700", marginTop: space.lg, marginBottom: space.sm },
        heading3: { color: colors.textPrimary, fontSize: 16, fontWeight: "700", marginTop: space.md, marginBottom: 4 },
        strong: { fontWeight: "700", color: colors.textPrimary },
        em: { fontStyle: "italic", color: colors.textSecondary },
        paragraph: { marginBottom: space.sm, color: colors.textSecondary },
        list_item: { marginBottom: 4, color: colors.textSecondary },
        bullet_list: { marginBottom: space.sm },
        ordered_list: { marginBottom: space.sm },
        blockquote: { backgroundColor: colors.brandSoft, borderLeftWidth: 3, borderLeftColor: colors.brand, paddingLeft: space.md, paddingVertical: space.sm, marginVertical: space.sm, borderRadius: 6 },
        link: { color: colors.brand, textDecorationLine: "underline" },
        code_inline: { backgroundColor: colors.surface, color: colors.textPrimary, paddingHorizontal: 4, borderRadius: 3, fontFamily: typography.mono as unknown as string, fontSize: 13 },
        hr: { backgroundColor: colors.border, height: 1, marginVertical: space.md },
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
          testID="terms-back-btn"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Terms of Service</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator testID="terms-of-service-scroll">
        <Markdown
          style={mdStyles}
          onLinkPress={(url) => {
            try {
              mixpanel.track("terms_of_service_link", { url });
              Linking.openURL(url);
            } catch { /* noop */ }
            return false;
          }}
        >
          {TERMS_OF_SERVICE_MD}
        </Markdown>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  backBtn: { width: 36, height: 36, borderRadius: radii.pill, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700", color: colors.textPrimary, letterSpacing: -0.2 },
  body: { paddingHorizontal: space.lg, paddingBottom: space.xl },
});
