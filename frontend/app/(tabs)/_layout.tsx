import { useEffect, useState } from "react";
import { Tabs, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View, ActivityIndicator, AppState } from "react-native";

import { colors } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";

// SEC-003 defense-in-depth: even if a user reaches /(tabs) via deep link or
// navigation-state restore, this layout-level gate re-checks premium status
// and boots them back to /paywall if not entitled.
function usePremiumGate() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      try {
        const id = await getOrCreateDeviceId();
        const st = await api.premiumStatus(id);
        if (cancelled) return;
        if (!st.active) {
          router.replace("/paywall");
          return;
        }
        setChecking(false);
      } catch {
        // Network failure — do NOT let the user in silently. Route to paywall
        // which has an offline-tolerant UI and Restore flow.
        if (!cancelled) router.replace("/paywall");
      }
    };

    check();

    // Re-check whenever the app returns to the foreground. If a subscription
    // expired while the app was backgrounded, this catches it.
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void check();
    });
    return () => { cancelled = true; sub.remove(); };
  }, [router]);

  return checking;
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const checking = usePremiumGate();

  if (checking) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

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
