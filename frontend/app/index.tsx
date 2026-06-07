import { useEffect } from "react";
import { View, ActivityIndicator, StyleSheet, Text } from "react-native";
import { useRouter } from "expo-router";

import { colors, typography } from "@/src/lib/theme";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { api } from "@/src/lib/api";
import { storage } from "@/src/utils/storage";

const ONBOARDED_KEY = "ironlock_onboarded";

export default function Index() {
  const router = useRouter();

  useEffect(() => {
    (async () => {
      try {
        const id = await getOrCreateDeviceId();
        // Retry registerDevice up to 3x — first call sometimes fails during cold start.
        let registered = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await api.registerDevice(id);
            registered = true;
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          }
        }
        // check if active lock exists -> route directly to lock-active
        try {
          const status = await api.lockStatus(id);
          if ((status as any).active) {
            router.replace("/lock-active");
            return;
          }
        } catch {}
        const done = await storage.getItem(ONBOARDED_KEY, false);
        if (done) {
          router.replace("/(tabs)");
        } else {
          router.replace("/onboarding");
        }
      } catch (e) {
        console.warn("Init error", e);
        // fall through to onboarding anyway
        router.replace("/onboarding");
      }
    })();
  }, [router]);

  return (
    <View style={styles.container} testID="splash-screen">
      <View style={styles.brandMark}>
        <View style={styles.brandBar} />
        <View style={[styles.brandBar, styles.brandBarShort]} />
      </View>
      <Text style={styles.brand} testID="splash-brand">IRONLOCK</Text>
      <Text style={styles.subtitle}>The Nuclear Discipline Engine</Text>
      <ActivityIndicator color={colors.brand} style={{ marginTop: 40 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  brandMark: {
    width: 56,
    height: 56,
    marginBottom: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  brandBar: {
    width: 28,
    height: 4,
    backgroundColor: colors.brand,
    marginVertical: 3,
  },
  brandBarShort: {
    width: 18,
  },
  brand: {
    ...typography.hero,
    color: colors.textPrimary,
    letterSpacing: 4,
  },
  subtitle: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: 8,
  },
});
