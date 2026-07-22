import { Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { useIconFonts } from "@/src/hooks/use-icon-fonts";
import { ErrorBoundary } from "@/src/components/ErrorBoundary";
import { installCrashHandlers, addBreadcrumb } from "@/src/lib/crash-reporter";
import { analytics } from "@/src/lib/analytics";

// Install global JS error handlers before ANY other JS runs. This catches
// uncaught rejections + errors that would otherwise surface in Play Console
// as com.facebook.react.common.JavascriptException with no stack trace.
installCrashHandlers();
addBreadcrumb("app cold-start");

// SEC-005: apply persisted analytics consent (default off if not yet chosen).
// Users opt in via Settings → Contribute anonymous usage data.
void analytics.initFromConsent();

// Keep the native splash visible from cold start until icon fonts register.
// Required because @expo/vector-icons' componentDidMount fallback fires
// Font.loadAsync against a broken vendor path if any <Icon> mounts before
// the family is registered — which throws on Android Expo Go.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useIconFonts();
  const pathname = usePathname();

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  // Firebase Analytics screen tracking — fires on every route change.
  // No-ops in Expo Go / web preview (native module absent).
  useEffect(() => {
    if (!pathname) return;
    // Normalize `/blocklist` → `blocklist`, `/(tabs)/settings` → `tabs_settings`.
    const clean = pathname.replace(/^\/+/, "").replace(/[()/]+/g, "_") || "root";
    analytics.logScreenView(clean);
    addBreadcrumb(`nav ${pathname}`);
  }, [pathname]);

  // If the CDN is unreachable we fall through on error rather than wedging
  // the app — icons will tofu, but the app still boots.
  if (!loaded && !error) return null;

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: "#050505" },
            animation: "fade",
          }}
        />
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
