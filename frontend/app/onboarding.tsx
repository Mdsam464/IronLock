import { useState, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Dimensions,
  ScrollView,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { storage } from "@/src/utils/storage";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";

const { width: W, height: WIN_H } = Dimensions.get("window");
const ONBOARDED_KEY = "ironlock_onboarded";

// Reserve vertical space for header (~88) + dots row (~32) + footer button (~96) + safe-area paddings (~48).
const PAGE_H = Math.max(360, WIN_H - 264);

type Step = {
  id: string;
  title: string;
  body: string;
  icon: keyof typeof Ionicons.glyphMap;
  cta: string;
  action: () => Promise<void> | void;
  tips?: { title: string; lines: string[] }[];
};

export default function Onboarding() {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  const steps: Step[] = [
    {
      id: "accessibility",
      title: "Accessibility Service",
      body:
        "Allows IronLock to detect when a blocked app opens and immediately show the lock overlay. This is the core engine — without it, locks can be bypassed.",
      icon: "eye-outline",
      cta: NATIVE_AVAILABLE ? "Enable Accessibility" : "Continue (Preview)",
      action: async () => {
        if (NATIVE_AVAILABLE) await native.openAccessibilitySettings();
      },
      tips: [
        {
          title: "To enable Accessibility:",
          lines: ["Go to  Installed Apps  ›  IronLock  ›  ON"],
        },
        {
          title: "If the toggle won't stay ON (\"Allow restricted settings\")",
          lines: [
            "1) On your Android device, open the Settings app.",
            "2) Tap Apps.",
            "3) Tap the app that you want to turn on a restricted setting for.",
            "     Tip: If you can't find it, first tap See all apps or App info.",
            "4) Tap More  and then  Allow restricted settings.",
            "Follow the on-screen instructions.",
          ],
        },
      ],
    },
    {
      id: "vpn",
      title: "Local VPN Filter",
      body:
        "A local-only DNS sinkhole that blocks adult and gambling domains across every browser — Chrome, Brave, even Incognito. Your traffic never leaves your phone.",
      icon: "shield-checkmark-outline",
      cta: NATIVE_AVAILABLE ? "Grant VPN Permission" : "Continue (Preview)",
      action: async () => {
        if (NATIVE_AVAILABLE) await native.startVpn([]);
      },
      tips: [
        {
          title: "For complete browser blocking:",
          lines: [
            "Chrome / Firefox have a built-in \"Secure DNS\" (DoH) that bypasses our filter.",
            "Open Chrome  ›  Settings  ›  Privacy & security  ›  Use secure DNS  ›  OFF.",
            "Repeat for Firefox  ›  Settings  ›  Privacy & Security  ›  DNS over HTTPS  ›  OFF.",
          ],
        },
        {
          title: "Alternative (recommended for strongest protection):",
          lines: [
            "Android Settings  ›  Connections  ›  More connection settings  ›  Private DNS",
            "Choose \"Private DNS provider hostname\" and enter:",
            "      family.adguard-dns.com",
            "This works system-wide and cannot be bypassed by DoH.",
          ],
        },
      ],
    },
    {
      id: "admin",
      title: "Device Administrator",
      body:
        "Required to prevent uninstalling IronLock while a Nuclear lock is active. The button to deactivate Admin will be sealed until your timer expires.",
      icon: "lock-closed-outline",
      cta: NATIVE_AVAILABLE ? "Grant Admin Permission" : "Continue (Preview)",
      action: async () => {
        if (NATIVE_AVAILABLE) await native.requestDeviceAdmin();
      },
    },
    {
      id: "battery",
      title: "Battery Optimization",
      body:
        "Stops Android from killing IronLock in the background. Without this, the lock can be silently terminated by aggressive battery savers.",
      icon: "battery-charging-outline",
      cta: NATIVE_AVAILABLE ? "Disable Optimization" : "Continue (Preview)",
      action: async () => {
        if (NATIVE_AVAILABLE) await native.requestBatteryOptimizationExemption();
      },
    },
  ];

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / W);
    if (i !== index) setIndex(i);
  };

  const next = async () => {
    await steps[index].action?.();
    if (index < steps.length - 1) {
      scrollRef.current?.scrollTo({ x: (index + 1) * W, animated: true });
      setIndex(index + 1);
    } else {
      await storage.setItem(ONBOARDED_KEY, true);
      router.replace("/(tabs)");
    }
  };

  const skip = async () => {
    await storage.setItem(ONBOARDED_KEY, true);
    router.replace("/(tabs)");
  };

  return (
    <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Text style={styles.brand} testID="onboarding-brand">IRONLOCK</Text>
        <Pressable onPress={skip} testID="onboarding-skip">
          <Text style={styles.skip}>SKIP</Text>
        </Pressable>
      </View>

      {!NATIVE_AVAILABLE && (
        <View style={styles.previewBanner} testID="preview-banner">
          <Ionicons name="information-circle" size={14} color={colors.brand} />
          <Text style={styles.previewBannerText}>
            Preview Mode — native permissions activate after a production build
          </Text>
        </View>
      )}

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={styles.pager}
      >
        {steps.map((s, i) => (
          <View
            key={s.id}
            style={[styles.page, { width: W, height: PAGE_H }]}
            testID={`onboarding-step-${i}`}
          >
            <ScrollView
              contentContainerStyle={styles.pageContent}
              showsVerticalScrollIndicator
              nestedScrollEnabled
              testID={`onboarding-page-scroll-${i}`}
            >
              <View style={styles.iconWrap}>
                <Ionicons name={s.icon} size={56} color={colors.brand} />
              </View>
              <Text style={styles.stepLabel}>
                STEP {i + 1} / {steps.length}
              </Text>
              <Text style={styles.title} testID="onboarding-step-title">{s.title}</Text>
              <Text style={styles.body}>{s.body}</Text>

              {s.tips?.map((tip, ti) => (
                <View key={ti} style={styles.tipCard} testID={`onboarding-tip-${i}-${ti}`}>
                  <View style={styles.tipHeader}>
                    <Ionicons name="information-circle" size={14} color={colors.brand} />
                    <Text style={styles.tipTitle}>{tip.title}</Text>
                  </View>
                  {tip.lines.map((ln, li) => (
                    <Text key={li} style={styles.tipLine}>
                      {ln}
                    </Text>
                  ))}
                </View>
              ))}
            </ScrollView>
          </View>
        ))}
      </ScrollView>

      <View style={styles.dots}>
        {steps.map((_, i) => (
          <View
            key={i}
            style={[styles.dot, i === index && styles.dotActive]}
          />
        ))}
      </View>

      <View style={styles.footer}>
        <Pressable
          style={styles.primaryBtn}
          onPress={next}
          testID="permission-grant-button"
        >
          <Text style={styles.primaryBtnText}>
            {index === steps.length - 1 ? "ENTER IRONLOCK" : steps[index].cta}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  brand: { ...typography.label, color: colors.textPrimary, letterSpacing: 3 },
  skip: { ...typography.label, color: colors.textSecondary },
  previewBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.borderActive,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    marginHorizontal: space.lg,
    borderRadius: radii.sm,
  },
  previewBannerText: { color: colors.brand, fontSize: 11, flexShrink: 1 },
  pager: { flexGrow: 0 },
  page: {
    // height is set inline (= PAGE_H) so inner ScrollView has a bounded
    // parent and can actually scroll vertically.
  },
  pageContent: {
    paddingHorizontal: space.xl,
    paddingTop: space.xxl,
    paddingBottom: space.xl,
    alignItems: "flex-start",
  },
  tipCard: {
    marginTop: space.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderActive,
    borderRadius: radii.sm,
    alignSelf: "stretch",
  },
  tipHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  tipTitle: {
    color: colors.brand,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  tipLine: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 4,
  },
  iconWrap: {
    width: 96,
    height: 96,
    borderWidth: 1,
    borderColor: colors.borderActive,
    backgroundColor: colors.brandSoft,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: space.xl,
    borderRadius: radii.sm,
  },
  stepLabel: { ...typography.label, color: colors.brand, marginBottom: space.md },
  title: {
    ...typography.h1,
    color: colors.textPrimary,
    marginBottom: space.md,
  },
  body: {
    ...typography.body,
    color: colors.textSecondary,
    paddingRight: space.lg,
  },
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    paddingVertical: space.md,
    gap: 8,
  },
  dot: {
    width: 24,
    height: 3,
    backgroundColor: colors.surfaceElevated,
  },
  dotActive: { backgroundColor: colors.brand },
  footer: {
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
  },
  primaryBtn: {
    backgroundColor: colors.brand,
    paddingVertical: 18,
    alignItems: "center",
    borderRadius: radii.sm,
  },
  primaryBtnText: {
    color: colors.bg,
    ...typography.label,
    fontSize: 13,
    letterSpacing: 2,
    fontWeight: "800",
  },
});
