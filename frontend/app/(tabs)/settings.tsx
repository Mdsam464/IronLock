import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  Platform,
  Animated,
  Easing,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, LinearGradient as SvgLinearGradient, Stop, Rect, Circle, Path } from "react-native-svg";
import { useFocusEffect, useRouter } from "expo-router";
import {
  Crown,
  TrendingUp,
  BriefcaseBusiness,
  Layers,
  Smartphone,
  Copy,
  CreditCard,
  Megaphone,
  SlidersHorizontal,
  FileText,
  Trash2,
  ChevronRight,
  Shield,
  LogOut,
  Info,
} from "lucide-react-native";

import { api, clearDeviceToken } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { storage } from "@/src/utils/storage";
import { signInWithGoogle, signOut, getSession, type Session } from "@/src/lib/auth";
import { isIndianRegion } from "@/src/lib/phone-auth";
import { openSupportEmail, SUPPORT_EMAIL } from "@/src/lib/support";
import { registerPush, getPermissionState, getDiagnostics, type PermissionState, type PushDiagnostics } from "@/src/lib/push";
import { rateFromSettings } from "@/src/lib/rating";
import { mixpanel } from "@/src/lib/mixpanel";
import { analytics } from "@/src/lib/analytics";
import { showPrivacyOptionsForm, shouldShowPrivacyOptions } from "@/src/ads/consent";
import { loadOnboarding, saveOnboarding, type UserIntent } from "@/src/lib/onboarding-store";
import { openManageSubscription } from "@/src/lib/manage-subscription";
import * as Clipboard from "expo-clipboard";
import type { PushSettings } from "@/src/lib/api";
import { SettingsDetailSection, SettingsDetailRow, SettingsDetailDivider, SettingsDetailFooter } from "@/src/components/SettingsDetailRows";

const COLORS = {
  background: "#F3F7FE",
  white: "#FFFFFF",
  blue: "#287AF5",
  blueLight: "#E8F1FF",
  navy: "#15223D",
  text: "#26344C",
  secondary: "#7E8DA7",
  border: "#E6ECF5",
  red: "#F04452",
  redLight: "#FFF0F2",
  orange: "#FF9F1C",
  green: "#24C990",
  purple: "#8C5CF6",
};

function GoogleG({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <Path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <Path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <Path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </Svg>
  );
}

type IconType = ComponentType<{ size?: number; color?: string; strokeWidth?: number; fill?: string }>;

function NotifBell({ size = 26 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {/* top knob */}
      <Circle cx="12" cy="3" r="1.25" fill="#FF9F1C" />
      {/* bell body */}
      <Path
        fill="#FF9F1C"
        d="M12 3.6c-3.2 0-5.4 2.45-5.4 5.55v2.9l-1.2 1.76a.95.95 0 0 0 .78 1.49h11.64a.95.95 0 0 0 .78-1.49L17.4 12.05V9.15C17.4 6.05 15.2 3.6 12 3.6z"
      />
      {/* clapper */}
      <Path fill="#FF9F1C" d="M9.5 17.6a2.5 2.5 0 0 0 5 0z" />
    </Svg>
  );
}

function NotifFlame({ size = 26 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path fill="#F24A2E" d="M13 2c.4 2.2-.5 3.6-1.7 4.8C9.9 8.1 8.3 9.3 8.3 11.6c0 .3 0 .5.1.8-.6-.3-1.1-.9-1.4-1.7C6 11.7 5.4 13.2 5.4 14.8 5.4 18.2 8.3 21 12 21s6.6-2.8 6.6-6.2c0-2-.8-3.4-1.8-4.8-1-1.4-2.1-2.7-2.4-5-.1-1-.2-2-.4-3z" />
      {/* yellow inner flame, bottom-centre */}
      <Path fill="#FFD60A" d="M12 11.4c-.33 2-1.8 2.8-1.8 4.65 0 1.6 1.33 2.8 2.86 2.8 1.53 0 2.74-1.27 2.74-2.87 0-1.67-.95-2.6-1.68-3.95-.4.87-1.12 1.27-1.65.8-.47-.4-.6-1-.47-1.43z" />
    </Svg>
  );
}

function NotifCard({ size = 26 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="2.5" y="5" width="19" height="14" rx="3" fill="#8C5CF6" />
      {/* white line near the top */}
      <Rect x="2.5" y="8.3" width="19" height="1.7" fill="#FFFFFF" />
      <Circle cx="7" cy="15" r="1.7" fill="#FFFFFF" />
    </Svg>
  );
}

function NotifMegaphone({ size = 26 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {/* loudspeaker horn + body */}
      <Path fill="#28367C" d="M4 14.2V9.8c0-.9.7-1.6 1.6-1.6h2.1l8.7-3.9c.8-.4 1.8.2 1.8 1.1v12.9c0 .9-1 1.5-1.8 1.1l-8.7-3.9H5.6c-.9 0-1.6-.7-1.6-1.6z" />
      {/* stand / handle */}
      <Path fill="#28367C" d="M7.7 16.6l.6 3.1c.1.6.6 1 1.2 1h.9c.8 0 1.4-.7 1.2-1.5l-.6-2.9z" />
      {/* white line above where the stand attaches */}
      <Rect x="4.7" y="14.2" width="7.2" height="1.25" rx="0.6" fill="#FFFFFF" />
    </Svg>
  );
}

function AnalyticsBars({ size = 24 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="3" y="13" width="4.4" height="8" rx="2.2" fill="#287AF5" />
      <Rect x="9.8" y="8" width="4.4" height="13" rx="2.2" fill="#287AF5" />
      <Rect x="16.6" y="3.5" width="4.4" height="17.5" rx="2.2" fill="#287AF5" />
    </Svg>
  );
}

function SettingsGear() {
  return (
    <Svg width={52} height={52} viewBox="0 0 100 100">
      <Defs>
        <SvgLinearGradient id="gearGrad" x1="18" y1="12" x2="84" y2="90" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#8CB4FA" />
          <Stop offset="1" stopColor="#3E82F4" />
        </SvgLinearGradient>
      </Defs>
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <Rect key={a} x="43" y="18" width="14" height="15" rx="5.5" fill="url(#gearGrad)" transform={`rotate(${a} 50 50)`} />
      ))}
      <Circle cx="50" cy="50" r="28" fill="url(#gearGrad)" />
      <Circle cx="50" cy="50" r="12.5" fill="#FFFFFF" />
      <Circle cx="50" cy="50" r="8" fill="url(#gearGrad)" />
    </Svg>
  );
}

function SectionTitle({ children, info }: { children: string; info?: boolean }) {
  return (
    <View style={styles.sectionTitleRow}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {info ? <Info size={14} color={COLORS.secondary} strokeWidth={2} /> : null}
    </View>
  );
}

function SettingsRow({
  icon: Icon,
  title,
  subtitle,
  color = COLORS.blue,
  danger = false,
  plain = false,
  onPress,
  right,
  testID,
}: {
  icon: IconType;
  title: string;
  subtitle?: string;
  color?: string;
  danger?: boolean;
  plain?: boolean;
  onPress?: () => void;
  right?: React.ReactNode;
  testID?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={[styles.settingsRow, danger && styles.settingsRowDanger]}
      testID={testID}
    >
      {plain ? (
        <View style={styles.plainIcon}>
          <Icon size={23} color={danger ? COLORS.red : color} strokeWidth={2} />
        </View>
      ) : (
        <View style={[styles.rowIcon, { backgroundColor: danger ? COLORS.redLight : COLORS.blueLight }]}>
          <Icon size={21} color={danger ? COLORS.red : color} strokeWidth={2} />
        </View>
      )}
      <View style={styles.rowContent}>
        <Text style={[styles.rowTitle, danger && { color: COLORS.red, fontWeight: "700" }]}>{title}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <ChevronRight size={20} color={danger ? COLORS.red : COLORS.secondary} /> : null)}
    </Pressable>
  );
}

function GlassToggle({ value, onValueChange }: { value: boolean; onValueChange: (v: boolean) => void }) {
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: value ? 1 : 0,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [value, anim]);

  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [3, 25] });
  const trackColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ["rgba(146,162,188,0.32)", "rgba(40,122,245,0.9)"],
  });
  const borderColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ["rgba(255,255,255,0.55)", "rgba(255,255,255,0.75)"],
  });

  return (
    <Pressable onPress={() => onValueChange(!value)} hitSlop={10}>
      <Animated.View style={[styles.glassTrack, { backgroundColor: trackColor, borderColor }]}>
        <LinearGradient
          colors={["rgba(255,255,255,0.5)", "rgba(255,255,255,0.05)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={styles.glassSheen}
          pointerEvents="none"
        />
        <Animated.View style={[styles.glassThumb, { transform: [{ translateX }] }]}>
          <LinearGradient
            colors={["#FFFFFF", "#E7EEF9"]}
            start={{ x: 0.1, y: 0 }}
            end={{ x: 0.9, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.glassThumbHighlight} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

function ToggleRow({
  icon,
  title,
  subtitle,
  value,
  onValueChange,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleIcon}>{icon}</View>
      <View style={styles.rowContent}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <GlassToggle value={value} onValueChange={onValueChange} />
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [premium, setPremium] = useState<{ active: boolean; tier: string | null; status?: string } | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const refreshAdminStatus = useCallback(async () => {
    try {
      const r = await api.adminWhoami();
      setIsAdmin(!!r.is_admin);
    } catch {
      setIsAdmin(false);
    }
  }, []);
  useEffect(() => { void refreshAdminStatus(); }, [session, refreshAdminStatus]);

  // --- Push notification state ---
  const [pushPerm, setPushPerm] = useState<PermissionState>("undetermined");
  const [pushSettings, setPushSettings] = useState<PushSettings | null>(null);
  const [pushSettingsError, setPushSettingsError] = useState("");
  const [diag, setDiag] = useState<PushDiagnostics | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [showAdPrivacy, setShowAdPrivacy] = useState(false);
  // Anonymous analytics reflects the real consent flag (essential analytics).
  const [analyticsOn, setAnalyticsOn] = useState(true);

  useEffect(() => {
    void (async () => {
      try { setShowAdPrivacy(await shouldShowPrivacyOptions()); } catch { /* noop */ }
      try { setAnalyticsOn(await analytics.hasConsent()); } catch { /* noop */ }
    })();
  }, []);

  const toggleAnalytics = useCallback(async (v: boolean) => {
    setAnalyticsOn(v);
    try {
      await analytics.setConsent(v);
      // Re-read authoritative value (analytics is essential and may stay on).
      setAnalyticsOn(await analytics.hasConsent());
    } catch { /* noop */ }
  }, []);

  const runDiagnostics = useCallback(async () => {
    setDiagBusy(true);
    try { setDiag(await getDiagnostics()); }
    catch (e: any) { setDiag({ available: false, isPhysicalDevice: false, permission: "denied", token: null, tokenError: String(e?.message ?? e) }); }
    finally { setDiagBusy(false); }
  }, []);
  const copyToken = useCallback(async (t: string) => {
    try {
      await Clipboard.setStringAsync(t);
      Alert.alert("Copied", "FCM token copied to clipboard.");
    } catch { Alert.alert("Copy failed"); }
  }, []);

  // --- Mixpanel diagnostics ---
  type MpDiagResult = {
    ok: boolean;
    distinct_id: string;
    diag: ReturnType<typeof mixpanel.diagnostics>;
    fire?: Awaited<ReturnType<typeof mixpanel.fireTestEventDirect>>;
  };
  const [mpResult, setMpResult] = useState<MpDiagResult | null>(null);
  const [mpBusy, setMpBusy] = useState(false);

  const runMixpanelTest = useCallback(async () => {
    setMpBusy(true);
    try {
      const diag = mixpanel.diagnostics();
      const distinct_id = `debug-${Date.now()}`;
      mixpanel.track("test_from_settings_sdk", { distinct_id });
      const fire = await mixpanel.fireTestEventDirect(distinct_id);
      setMpResult({ ok: fire.ok, distinct_id, diag, fire });
    } catch (e: any) {
      Alert.alert("Mixpanel test failed", e?.message || "unknown error");
    } finally {
      setMpBusy(false);
    }
  }, []);

  const refreshPushState = useCallback(async () => {
    try { setPushPerm(await getPermissionState()); } catch {}
    try {
      const did = await getOrCreateDeviceId();
      // A direct Settings link can bypass index's device initialization.
      // This only creates the backend record; it never requests OS permissions.
      await api.registerDevice(did);
      const r = await api.pushSettingsGet(did);
      setPushSettings(r.push_settings);
      setPushSettingsError("");
    } catch { setPushSettingsError("Could not load notification preferences. Please retry."); }
  }, []);
  useEffect(() => { refreshPushState(); }, [refreshPushState]);
  const updatePush = useCallback(async (patch: Partial<PushSettings>, enabling: boolean) => {
    setPushSettings((s) => ({ ...(s ?? {} as PushSettings), ...patch }));
    try {
      if (enabling && pushPerm !== "granted") {
        await registerPush();
        await refreshPushState();
      }
      const did = await getOrCreateDeviceId();
      await api.registerDevice(did);
      await api.pushSettingsUpdate(did, patch);
      if (patch.trial_reminders !== undefined) {
        const { syncTrialReminders } = await import("@/src/lib/trial-reminders");
        await syncTrialReminders();
      }
    } catch { refreshPushState(); }
  }, [pushPerm, refreshPushState]);
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<UserIntent | null>(null);

  const setUserIntent = useCallback(async (next: UserIntent) => {
    setIntent(next);
    try {
      await saveOnboarding({ intent: next });
      analytics.logEvent("settings_intent_changed", { intent: next });
    } catch { /* non-fatal */ }
  }, []);

  const load = useCallback(async () => {
    const id = await getOrCreateDeviceId();
    setDeviceId(id);
    try {
      const p = await api.premiumStatus(id);
      setPremium(p);
    } catch {}
    setSession(await getSession());
    void refreshAdminStatus();
    try {
      const ob = await loadOnboarding();
      setIntent(ob.intent ?? null);
    } catch { /* non-fatal */ }
  }, [refreshAdminStatus]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // ---- Google Sign-In ----
  const doSignIn = async () => {
    setBusy(true);
    try {
      const s = await signInWithGoogle();
      setSession(s);
      void refreshAdminStatus();
      Alert.alert(
        "Welcome, " + (s.user.name || s.user.email || "friend"),
        "Your IronLock account is now linked to Google. Premium and history will follow you across devices.",
      );
    } catch (e: any) {
      const msg = e?.message || "Sign-in failed";
      if (!msg.toLowerCase().includes("cancel")) Alert.alert("Sign-in failed", msg);
    } finally {
      setBusy(false);
    }
  };

  const doSignOut = async () => {
    Alert.alert(
      "Sign out?",
      "Your local data stays on this device. Sign in again anytime to restore your account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign Out", style: "destructive", onPress: async () => {
          setBusy(true);
          try { await signOut(); } catch {}
          setSession(null);
          setBusy(false);
        }},
      ],
    );
  };

  const copyDeviceId = async () => {
    if (!deviceId) return;
    try {
      await Clipboard.setStringAsync(deviceId);
      Alert.alert("Copied", "Device ID copied to clipboard.");
    } catch { Alert.alert("Copy failed"); }
  };

  const requestDelete = () => {
    if (!deviceId) return;
    Alert.alert(
      "Delete all your data?",
      "This permanently erases your Device ID record, lock history, focus stats, whitelist, blocklist, and linked email from our servers. " +
        "Active Google Play subscriptions are NOT canceled — cancel them in Play Store → Subscriptions.\n\n" +
        "This action cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete Everything",
          style: "destructive",
          onPress: async () => {
            try {
              await api.deleteAccount(deviceId);
              await storage.removeItem("ironlock_linked_email");
              await storage.removeItem("ironlock_onboarded");
              await storage.secureRemove("ironlock_device_id");
              await clearDeviceToken();
              Alert.alert(
                "Data deleted",
                "All your server data has been erased. The app will now reset.",
                [{ text: "OK", onPress: () => router.replace("/") }],
              );
            } catch (e: any) {
              Alert.alert("Failed", e?.message || `Could not delete. Email ${SUPPORT_EMAIL}`);
            }
          },
        },
      ],
    );
  };

  const premiumTitle = premium?.active
    ? premium.tier === "lifetime"
      ? "LIFETIME FREEDOM"
      : premium.tier === "annual"
      ? "ANNUAL MASTERY"
      : "MONTHLY MOMENTUM"
    : "FREE";

  const avatarInitial = (session?.user.name || session?.user.email || "U").trim().charAt(0).toUpperCase();

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerTitle}>Settings</Text>
            <Text style={styles.headerSubtitle}>Configure IronLock</Text>
          </View>
          <View style={styles.headerIcon}>
            <View style={styles.gearShadow}>
              <SettingsGear />
            </View>
          </View>
        </View>

        {/* PREMIUM */}
        <SectionTitle>PREMIUM</SectionTitle>
        <LinearGradient
          colors={["#5B93F7", "#2E73F0"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.premiumCard}
        >
          <Crown size={34} color="#FFC83D" fill="#FFC83D" style={styles.premiumCrown} />
          <View style={styles.premiumContent}>
            <Text style={styles.premiumTitle}>{premiumTitle}</Text>
            <Text style={styles.premiumSubtitle}>
              {premium?.active ? "All features unlocked." : "Upgrade to remove limits and unlock all features."}
            </Text>
          </View>
          {!premium?.active && (
            <Pressable style={styles.upgradeButton} onPress={() => router.push("/premium" as any)} testID="upgrade-button">
              <Text style={styles.upgradeText}>Upgrade</Text>
            </Pressable>
          )}
        </LinearGradient>
        {premium?.active && premium.tier !== "lifetime" && (
          <View style={[styles.card, { marginTop: 10 }]}>
            <SettingsRow
              icon={CreditCard}
              title="Manage subscription"
              subtitle="Cancel, pause, or change plan in Play Store"
              color={COLORS.purple}
              onPress={() => openManageSubscription(premium.tier ?? null, "settings")}
              testID="manage-subscription"
            />
          </View>
        )}

        {/* WHICH MODE? */}
        <SectionTitle>MY GOALS & RULES</SectionTitle>
        <View style={styles.card}>
          <SettingsRow icon={SlidersHorizontal} title="Goals & rules" subtitle="Edit goals, apps, focus sessions and trading preferences" onPress={() => router.push("/setup-rules")} testID="settings-goals-rules" />
        </View>
        <SectionTitle info>WHICH MODE?</SectionTitle>
        <View style={styles.modeOptions}>
          {([
            { key: "trading", name: "Trading", Icon: TrendingUp },
            { key: "productivity", name: "Productivity", Icon: BriefcaseBusiness },
            { key: "both", name: "Both", Icon: Layers },
          ] as const).map(({ key, name, Icon }) => {
            const active = intent === key;
            return (
              <Pressable
                key={key}
                onPress={() => setUserIntent(key as UserIntent)}
                style={[styles.modeButton, active && styles.modeButtonActive]}
                testID={`settings-mode-${key}`}
              >
                <Icon size={18} color={active ? COLORS.white : COLORS.text} />
                <Text style={[styles.modeButtonText, active && styles.modeButtonTextActive]}>{name}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.modeDescription}>
          Tailors the Vault CTAs and future nudges. You can change this any time.
        </Text>

        {/* OWNER (admin only) */}
        {isAdmin && (
          <>
            <SectionTitle>OWNER</SectionTitle>
            <View style={styles.card}>
              <SettingsRow
                icon={Shield}
                title="Admin Dashboard"
                subtitle="Business metrics · Force-update controls"
                onPress={() => router.push("/admin" as any)}
                testID="owner-admin-dashboard-button"
              />
              <View style={styles.separator} />
              <SettingsRow
                icon={Megaphone}
                title="AdMob Diagnostics"
                subtitle="Register test devices · Live event log · Force test ads"
                onPress={() => router.push("/ad-diagnostics" as any)}
                testID="owner-ad-diagnostics-button"
              />
            </View>
          </>
        )}

        {/* ACCOUNT */}
        <SectionTitle>ACCOUNT</SectionTitle>
        {session ? (
          <View style={styles.accountCard}>
            <View style={styles.accountTop}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{avatarInitial}</Text>
              </View>
              <View style={styles.accountDetails}>
                <Text style={styles.accountName} numberOfLines={1}>{session.user.name || "Signed in"}</Text>
                <Text style={styles.accountEmail} numberOfLines={1}>{session.user.email}</Text>
              </View>
              <View style={styles.googleBadge}>
                <GoogleG size={16} />
                <Text style={styles.googleText}>Google</Text>
              </View>
            </View>
            <Text style={styles.accountInfo}>
              Your IronLock data will sync across any device signed in with this Google account.
            </Text>
            <Pressable style={[styles.signOutButton, busy && { opacity: 0.5 }]} onPress={doSignOut} disabled={busy} testID="google-signout-button">
              <LogOut size={18} color={COLORS.red} />
              <Text style={styles.signOutText}>Sign out</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.accountCard}>
            <Text style={styles.accountName}>Sign in with Google</Text>
            <Text style={[styles.accountInfo, { marginTop: 6 }]}>
              Sync your premium, focus stats, and blocklists across devices.
            </Text>
            <Pressable style={[styles.googleSignInBtn, busy && { opacity: 0.5 }]} onPress={doSignIn} disabled={busy} testID="google-signin-button">
              <GoogleG size={18} />
              <Text style={styles.googleSignInText}>Continue with Google</Text>
            </Pressable>
            {isIndianRegion() && (
              <Pressable style={styles.emailBtn} onPress={() => router.push("/create-account" as any)} testID="phone-signin-button">
                <Smartphone size={15} color={COLORS.blue} />
                <Text style={styles.emailBtnText}>OR SIGN IN WITH PHONE (INDIA)</Text>
              </Pressable>
            )}
            {Platform.OS === "web" && (
              <Text style={styles.captionMono}>
                Google Sign-In requires a native Android build. Use the Publish button to test it on your device.
              </Text>
            )}
          </View>
        )}

        {/* DEVICE */}
        <SectionTitle>DEVICE</SectionTitle>
        <View style={styles.deviceCard}>
          <View style={styles.rowIcon}>
            <Smartphone size={22} color={COLORS.blue} />
          </View>
          <View style={styles.rowContent}>
            <Text style={styles.rowTitle}>Device ID</Text>
            <Text style={styles.deviceId} numberOfLines={1}>{deviceId}</Text>
          </View>
          <Pressable onPress={copyDeviceId} accessibilityLabel="Copy device ID" style={styles.copyButton} testID="copy-device-id">
            <Copy size={20} color={COLORS.blue} />
          </Pressable>
        </View>

        {/* NOTIFICATIONS */}
        <SectionTitle>NOTIFICATIONS</SectionTitle>
        {!!pushSettingsError && <View style={styles.notificationError}>
          <Text testID="settings-notification-error" accessibilityRole="alert" style={styles.notificationErrorText}>{pushSettingsError}</Text>
          <Pressable testID="settings-notification-retry" accessibilityRole="button" onPress={() => void refreshPushState()} style={styles.notificationRetry}><Text style={styles.notificationRetryText}>Retry</Text></Pressable>
        </View>}
        <View style={styles.card}>
          <ToggleRow
            icon={<NotifBell />}
            title="Lock reminders"
            subtitle="Nudges before / after a scheduled lock"
            value={pushSettings?.lock_reminders ?? true}
            onValueChange={(v) => updatePush({ lock_reminders: v }, v)}
          />
          <View style={styles.separator} />
          <ToggleRow
            icon={<NotifFlame />}
            title="Streak & habit nudges"
            subtitle="Milestones like 7-day streaks"
            value={pushSettings?.streak_nudges ?? true}
            onValueChange={(v) => updatePush({ streak_nudges: v }, v)}
          />
          <View style={styles.separator} />
          <ToggleRow
            icon={<NotifCard />}
            title="Trial & billing"
            subtitle="Trial ending soon, renewal reminders"
            value={pushSettings?.trial_reminders ?? true}
            onValueChange={(v) => updatePush({ trial_reminders: v }, v)}
          />
          <View style={styles.separator} />
          <ToggleRow
            icon={<NotifMegaphone />}
            title="News & updates"
            subtitle="Feature drops, tips, occasional offers"
            value={pushSettings?.promotional ?? true}
            onValueChange={(v) => updatePush({ promotional: v }, v)}
          />
        </View>

        {/* PRIVACY */}
        <SectionTitle>PRIVACY</SectionTitle>
        <View style={styles.card}>
          <ToggleRow
            icon={<AnalyticsBars />}
            title="Anonymous analytics"
            subtitle="IronLock collects anonymous usage data to improve the app — screen views, feature usage, and lock session outcomes. Identified only by a random device ID. No content, no location, no PII."
            value={analyticsOn}
            onValueChange={toggleAnalytics}
          />
          <View style={styles.separator} />
          <SettingsRow
            icon={SlidersHorizontal}
            title="Ad privacy choices"
            subtitle="Manage or withdraw consent for personalized rewarded ads."
            plain
            onPress={async () => {
              try {
                mixpanel.track("ad_privacy_choices_tapped", { has_form: showAdPrivacy });
                if (showAdPrivacy) {
                  await showPrivacyOptionsForm();
                  mixpanel.track("ad_privacy_form_opened");
                } else {
                  Alert.alert(
                    "Ad privacy choices",
                    "Rewarded ads in IronLock only show when you tap 'Watch Ad'. Because you're outside the EU/EEA, Google's Consent Management Platform does not require an explicit form for you.\n\nYou can still: (1) reset your advertising ID via Android → Settings → Google → Ads, (2) subscribe to Premium to remove ads entirely, or (3) tap 'Learn more' below for the full picture.",
                    [
                      { text: "Close", style: "cancel" },
                      { text: "Learn more", onPress: () => router.push("/ad-consent" as any) },
                    ],
                  );
                }
              } catch { /* noop */ }
            }}
            testID="ad-privacy-choices"
          />
          <View style={styles.separator} />
          <SettingsRow
            icon={FileText}
            title="Privacy policy"
            subtitle="What we collect, who we share it with, and how to opt out."
            plain
            onPress={() => { mixpanel.track("privacy_policy_row_tapped"); router.push("/privacy-policy" as any); }}
            testID="privacy-policy-row"
          />
          <View style={styles.separator} />
          <SettingsRow
            icon={FileText}
            title="Terms of Service"
            subtitle="The rules for using IronLock, including trading and broker features."
            plain
            onPress={() => { mixpanel.track("terms_of_service_row_tapped"); router.push("/terms-of-service" as any); }}
            testID="terms-of-service-row"
          />
          <View style={styles.separator} />
          <SettingsRow
            icon={Trash2}
            title="Delete my data"
            subtitle="Permanently erase all data tied to this device from our servers."
            danger
            plain
            onPress={requestDelete}
            testID="delete-my-data-button"
          />
        </View>

        {/* PUSH DEBUG */}
        <SettingsDetailSection title="PUSH DEBUG" testID="settings-push-debug">
          <SettingsDetailRow
            icon="bug"
            title={diagBusy ? "Checking…" : "Check FCM registration"}
            subtitle="Verify push notification setup"
            busy={diagBusy}
            debug
            onPress={runDiagnostics}
            testID="push-diag-run"
          />
          {diag && (
            <>
              <View style={styles.separator} />
              <View style={styles.debugBox}>
                <Text style={styles.debugText}>Module available: <Text style={styles.debugBold}>{String(diag.available)}</Text></Text>
                <Text style={styles.debugText}>Physical device: <Text style={styles.debugBold}>{String(diag.isPhysicalDevice)}</Text></Text>
                <Text style={styles.debugText}>Permission: <Text style={styles.debugBold}>{diag.permission}</Text></Text>
                {diag.tokenError && <Text style={[styles.debugText, { color: COLORS.red }]}>Error: {diag.tokenError}</Text>}
              </View>
              {diag.token ? (
                <>
                  <View style={styles.separator} />
                  <SettingsRow
                    icon={Copy}
                    title="Copy FCM token"
                    subtitle={diag.token}
                    onPress={() => copyToken(diag.token!)}
                    testID="push-diag-copy-token"
                  />
                </>
              ) : (
                <View style={styles.debugBox}>
                  <Text style={[styles.debugText, { color: COLORS.red }]}>No FCM token yet. Grant notification permission and reopen the app.</Text>
                </View>
              )}
            </>
          )}
        </SettingsDetailSection>

        {/* MIXPANEL DEBUG */}
        <SettingsDetailSection title="MIXPANEL DEBUG" testID="settings-mixpanel-debug">
          <SettingsDetailRow
            icon="analytics"
            title={mpBusy ? "Sending test event…" : "Send Mixpanel test event"}
            subtitle="Test event for analytics"
            busy={mpBusy}
            debug
            onPress={runMixpanelTest}
            testID="mp-diag-run"
          />
          {mpResult && (
            <>
              <View style={styles.separator} />
              <View style={styles.debugBox}>
                <Text style={styles.debugText}>Result: <Text style={[styles.debugBold, { color: mpResult.ok ? COLORS.green : COLORS.red }]}>{mpResult.ok ? "✅ Accepted by Mixpanel" : "❌ Rejected"}</Text></Text>
                <Text style={styles.debugText}>Token: <Text style={styles.debugBold}>{mpResult.diag.token_masked}</Text> (source: {mpResult.diag.token_source})</Text>
                <Text style={styles.debugText}>Server: <Text style={styles.mono}>{mpResult.diag.server_url}</Text></Text>
                <Text style={styles.debugText}>Native module: <Text style={styles.debugBold}>{String(mpResult.diag.native_module_loaded)}</Text></Text>
                <Text style={styles.debugText}>SDK initialized: <Text style={styles.debugBold}>{String(mpResult.diag.initialized)}</Text></Text>
                <Text style={styles.debugText}>Platform: <Text style={styles.debugBold}>{mpResult.diag.platform}</Text></Text>
                {mpResult.fire?.http_status !== undefined && (
                  <Text style={styles.debugText}>HTTP: <Text style={styles.debugBold}>{mpResult.fire.http_status}</Text> body=<Text style={styles.mono}>{mpResult.fire.body}</Text></Text>
                )}
                {mpResult.fire?.error && <Text style={[styles.debugText, { color: COLORS.red }]}>Error: {mpResult.fire.error}</Text>}
              </View>
              <View style={styles.separator} />
              <SettingsRow
                icon={Copy}
                title="Copy distinct_id"
                subtitle={mpResult.distinct_id}
                onPress={async () => {
                  await Clipboard.setStringAsync(mpResult.distinct_id);
                  Alert.alert("Copied", `distinct_id: ${mpResult.distinct_id}\n\nOpen Mixpanel → Live View and filter by this ID to see the test event.`);
                }}
                testID="mp-diag-copy-distinct-id"
              />
            </>
          )}
        </SettingsDetailSection>

        {/* SUPPORT */}
        <SettingsDetailSection title="SUPPORT" testID="settings-support">
          <SettingsDetailRow icon="star" title="Rate IronLock" subtitle="Enjoying the app? Leave us a review." onPress={() => { void rateFromSettings(); }} testID="rate-app-button" />
          <SettingsDetailDivider />
          <SettingsDetailRow icon="bulb" title="Suggestions & feedback" subtitle="Ideas, bugs, or just say hi." onPress={() => { mixpanel.track("feedback_row_tapped"); router.push("/feedback" as any); }} testID="feedback-row" />
          <SettingsDetailDivider />
          <SettingsDetailRow icon="mail" title="Contact Support" subtitle={SUPPORT_EMAIL} onPress={() => openSupportEmail({ subject: "IronLock Support Request", deviceId })} testID="contact-support-button" />
          <SettingsDetailDivider />
          <SettingsDetailRow
            icon="bug"
            title="Report a bug"
            onPress={() => openSupportEmail({
              subject: "IronLock — Report a Bug",
              body: "Describe the bug:\n\nSteps to reproduce:\n1.\n2.\n3.\n\nWhat you expected:\n\nWhat happened instead:\n",
              deviceId,
            })}
            testID="report-bug-button"
          />
        </SettingsDetailSection>

        <SettingsDetailFooter />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollView: { flex: 1 },
  scrollContent: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 32 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  headerTitle: { fontSize: 30, fontWeight: "800", color: COLORS.navy, letterSpacing: -0.7 },
  headerSubtitle: { fontSize: 15, color: COLORS.text, marginTop: 3 },
  headerIcon: { width: 64, height: 64, alignItems: "center", justifyContent: "center" },
  gearShadow: {
    alignItems: "center", justifyContent: "center",
    shadowColor: "#2E73F0", shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.28, shadowRadius: 10, elevation: 5,
  },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 20, marginBottom: 10 },
  sectionTitle: { fontSize: 13, fontWeight: "800", color: "#43536D", letterSpacing: 1.5 },
  premiumCard: {
    flexDirection: "row", alignItems: "center", borderRadius: 20, padding: 15, minHeight: 100,
    shadowColor: COLORS.blue, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.28, shadowRadius: 14, elevation: 6,
  },
  premiumCrown: { marginRight: 13 },
  premiumContent: { flex: 1, paddingRight: 6 },
  premiumTitle: { fontSize: 18, fontWeight: "800", color: COLORS.white },
  premiumSubtitle: { fontSize: 12, lineHeight: 17, color: "#FFFFFF", marginTop: 3 },
  upgradeButton: { backgroundColor: "#1C5FD6", borderRadius: 24, paddingVertical: 12, paddingHorizontal: 15, borderWidth: 1, borderColor: "#FFFFFF55" },
  upgradeText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  modeOptions: { flexDirection: "row", gap: 7 },
  modeButton: {
    flex: 1, minHeight: 45, borderRadius: 15, borderWidth: 1, borderColor: COLORS.border,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 5, backgroundColor: COLORS.white,
  },
  modeButtonActive: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  modeButtonText: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  modeButtonTextActive: { color: COLORS.white },
  modeDescription: { color: COLORS.secondary, fontSize: 13, lineHeight: 19, marginTop: 11 },
  card: { backgroundColor: COLORS.white, borderRadius: 19, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden" },
  settingsRow: { minHeight: 68, paddingVertical: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  settingsRowDanger: { backgroundColor: COLORS.redLight },
  plainIcon: { width: 28, alignItems: "center", justifyContent: "center" },
  rowIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: COLORS.blueLight, alignItems: "center", justifyContent: "center" },
  rowContent: { flex: 1, minWidth: 0 },
  rowTitle: { color: COLORS.navy, fontSize: 14, fontWeight: "600" },
  rowSubtitle: { color: COLORS.secondary, fontSize: 11.5, lineHeight: 16, marginTop: 3 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: COLORS.border, marginLeft: 60 },
  accountCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 15, borderWidth: 1, borderColor: COLORS.border },
  accountTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 49, height: 49, borderRadius: 25, backgroundColor: "#F07808", alignItems: "center", justifyContent: "center" },
  avatarText: { color: COLORS.white, fontSize: 24, fontWeight: "700" },
  accountDetails: { flex: 1, minWidth: 0 },
  accountName: { fontSize: 15, fontWeight: "800", color: COLORS.navy },
  accountEmail: { fontSize: 11, color: COLORS.secondary, marginTop: 4 },
  googleBadge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 16, backgroundColor: "#F1F6FF" },
  googleText: { fontSize: 11, fontWeight: "700", color: COLORS.text },
  accountInfo: { fontSize: 12, color: COLORS.secondary, lineHeight: 18, marginTop: 13 },
  signOutButton: { marginTop: 13, minHeight: 43, borderRadius: 24, backgroundColor: COLORS.redLight, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  signOutText: { fontSize: 13, color: COLORS.red, fontWeight: "800" },
  googleSignInBtn: { marginTop: 14, minHeight: 46, borderRadius: 24, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10 },
  googleSignInText: { fontSize: 14, color: COLORS.navy, fontWeight: "700" },
  emailBtn: { marginTop: 10, minHeight: 44, borderRadius: 24, backgroundColor: COLORS.blueLight, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  emailBtnText: { fontSize: 12, color: COLORS.blue, fontWeight: "800", letterSpacing: 1 },
  captionMono: { color: COLORS.secondary, fontSize: 11, marginTop: 10, lineHeight: 16 },
  deviceCard: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: COLORS.white, borderRadius: 19, padding: 13, borderWidth: 1, borderColor: COLORS.border },
  deviceId: { fontSize: 10.5, color: COLORS.blue, marginTop: 5 },
  copyButton: { padding: 6 },
  toggleRow: { flexDirection: "row", alignItems: "center", minHeight: 63, paddingVertical: 10, paddingHorizontal: 12, gap: 10 },
  notificationError: { backgroundColor: COLORS.redLight, borderRadius: 12, padding: 12, marginBottom: 10 },
  notificationErrorText: { color: COLORS.red, fontSize: 13, lineHeight: 18 },
  notificationRetry: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  notificationRetryText: { color: COLORS.blue, fontSize: 14, fontWeight: "600" },
  toggleIcon: { width: 28, alignItems: "center", justifyContent: "center" },
  glassTrack: { width: 52, height: 30, borderRadius: 15, borderWidth: 1, justifyContent: "center", overflow: "hidden" },
  glassSheen: { position: "absolute", top: 0, left: 0, right: 0, height: 16 },
  glassThumb: {
    width: 24, height: 24, borderRadius: 12, overflow: "hidden",
    borderWidth: 0.5, borderColor: "rgba(255,255,255,0.9)",
    shadowColor: "#17408F", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.32, shadowRadius: 3, elevation: 3,
  },
  glassThumbHighlight: { position: "absolute", top: 3.5, left: 4.5, width: 9, height: 6, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.9)" },
  debugBox: { paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  debugText: { color: COLORS.text, fontSize: 12, lineHeight: 17 },
  debugBold: { fontWeight: "700", color: COLORS.navy },
  mono: { fontFamily: Platform.OS === "ios" ? "Courier" : "monospace", fontSize: 11 },
});
