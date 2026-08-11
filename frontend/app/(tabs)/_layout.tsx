import { useEffect } from "react";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppState } from "react-native";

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

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarStyle: {
          backgroundColor: "#0A0A0A",
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 56 + insets.bottom,
          paddingBottom: insets.bottom,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: "700",
          letterSpacing: 1.5,
          textTransform: "uppercase",
        },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Vault",
          tabBarIcon: ({ color }) => (
            <Ionicons name="lock-closed" size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="browser"
        options={{
          title: "Browser",
          tabBarIcon: ({ color }) => (
            <Ionicons name="shield-checkmark" size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: "Focus",
          tabBarIcon: ({ color }) => (
            <Ionicons name="bar-chart" size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Settings",
          tabBarIcon: ({ color }) => (
            <Ionicons name="settings" size={20} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
