import { useEffect } from "react";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppState, StyleSheet } from "react-native";

import { colors } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";

// Freemium model — the /(tabs) tree is reachable by BOTH premium users and
// free users (Soft Lock only + rewarded ads). Premium status is fetched
// silently in the background so downstream feature-gating (Watch-Ad card
// visibility, lock-duration ceilings, "no ads" experience) can react in
// real time, but no aggressive redirect back to /paywall — the paywall
// is discoverable via the Watch-Ad "Remove ads · Go Premium" pill, the
// upsell modal every 3 ad views, and the tier banner on lock-setup.
function usePremiumRefresher() {
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const id = await getOrCreateDeviceId();
        await api.premiumStatus(id);
      } catch { /* silent — freemium tolerates offline */ }
    };
    void refresh();
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active" && !cancelled) void refresh();
    });
    return () => { cancelled = true; sub.remove(); };
  }, []);
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  usePremiumRefresher();

  const ICON_SIZE = 26;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // Clean look: active tab tinted brand blue for a clear "you are here"
        // signal; inactive tabs are pure black outlines on a white bar.
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: "#0F172A",
        tabBarStyle: {
          backgroundColor: "#FFFFFF",
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: 64 + insets.bottom,
          paddingBottom: insets.bottom,
          paddingTop: 8,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: "700",
          letterSpacing: 1.2,
          textTransform: "uppercase",
          marginTop: 2,
        },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Vault",
          tabBarIcon: ({ color }) => (
            <Ionicons name="lock-closed-outline" size={ICON_SIZE} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="browser"
        options={{
          title: "Browser",
          tabBarIcon: ({ color }) => (
            <Ionicons name="shield-checkmark-outline" size={ICON_SIZE} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: "Focus",
          tabBarIcon: ({ color }) => (
            <Ionicons name="bar-chart-outline" size={ICON_SIZE} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Settings",
          tabBarIcon: ({ color }) => (
            <Ionicons name="settings-outline" size={ICON_SIZE} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
