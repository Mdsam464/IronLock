import { useCallback, useEffect, useState, type ComponentType } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Alert,
  Platform,
  Switch,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, LinearGradient as SvgLinearGradient, Stop, Rect, Circle } from "react-native-svg";
import { useFocusEffect, useRouter } from "expo-router";
import {
  Crown,
  TrendingUp,
  BriefcaseBusiness,
  Layers,
  ShieldCheck,
  Ban,
  CheckCircle2,
  Eye,
  Smartphone,
  Copy,
  Bell,
  Flame,
  CreditCard,
  Megaphone,
  ChartNoAxesColumn,
  SlidersHorizontal,
  FileText,
  Trash2,
  Bug,
  Star,
  Lightbulb,
  Mail,
  ChevronRight,
  Shield,
  LogOut,
  Info,
} from "lucide-react-native";

import { api, clearDeviceToken } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { storage } from "@/src/utils/storage";
import { signInWithGoogle, signOut, getSession, type Session } from "@/src/lib/auth";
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

type IconType = ComponentType<{ size?: number; color?: string; strokeWidth?: number; fill?: string }>;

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
      <Circle cx="50" cy="50" r="11.5" fill="#FFFFFF" />
      <Circle cx="50" cy="50" r="5.5" fill="url(#gearGrad)" />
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
  onPress,
  right,
  testID,
}: {
  icon: IconType;
  title: string;
  subtitle?: string;
  color?: string;
  danger?: boolean;
  onPress?: () => void;
  right?: React.ReactNode;
  testID?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={styles.settingsRow}
      testID={testID}
    >
      <View style={[styles.rowIcon, { backgroundColor: danger ? COLORS.redLight : COLORS.blueLight }]}>
        <Icon size={21} color={danger ? COLORS.red : color} strokeWidth={2} />
      </View>
      <View style={styles.rowContent}>
        <Text style={[styles.rowTitle, danger && { color: COLORS.red, fontWeight: "700" }]}>{title}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <ChevronRight size={20} color={COLORS.secondary} /> : null)}
    </Pressable>
  );
}

function ToggleRow({
  icon: Icon,
  title,
  subtitle,
  color,
  value,
  onValueChange,
}: {
  icon: IconType;
  title: string;
  subtitle: string;
  color: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleIcon}>
        <Icon size={22} color={color} fill={color} strokeWidth={1.8} />
      </View>
      <View style={styles.rowContent}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: "#D7DEEA", true: COLORS.blue }}
        thumbColor={COLORS.white}
        ios_backgroundColor="#D7DEEA"
        style={styles.switch}
      />
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [premium, setPremium] = useState<{ active: boolean; tier: string | null; status?: string } | null>(null);
  const [email, setEmail] = useState("");
  const [linkedEmail, setLinkedEmail] = useState<string | null>(null);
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
      const r = await api.pushSettingsGet(did);
      setPushSettings(r.push_settings);
    } catch { /* no server settings yet */ }
  }, []);
  useEffect(() => { refreshPushState(); }, [refreshPushState]);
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
    const stored = await storage.getItem("ironlock_linked_email", "");
    if (typeof stored === "string" && stored.includes("@")) setLinkedEmail(stored);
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

  const linkEmail = async () => {
    if (!deviceId || !email.includes("@")) return;
    try {
      await api.linkAccount(deviceId, email);
      await storage.setItem("ironlock_linked_email", email);
      setLinkedEmail(email);
      setEmail("");
    } catch (e: any) {
      Alert.alert("Failed", e.message || "Could not link account");
    }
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

        {/* LOCK CONFIGURATION */}
        <SectionTitle>LOCK CONFIGURATION</SectionTitle>
        <View style={styles.card}>
          <SettingsRow icon={Ban} title="Blocklist" subtitle="Choose apps and websites to block" color={COLORS.red} onPress={() => router.push("/blocklist" as any)} testID="settings-blocklist" />
          <View style={styles.separator} />
          <SettingsRow icon={CheckCircle2} title="Whitelist (3 apps)" subtitle="Allowed apps that always work" color={COLORS.green} onPress={() => router.push("/whitelist" as any)} testID="settings-whitelist" />
          <View style={styles.separator} />
          <SettingsRow icon={ShieldCheck} title="Permissions center" subtitle="Manage required permissions" onPress={() => router.push("/(onboarding)/permissions" as any)} testID="settings-permissions" />
          <View style={styles.separator} />
          <SettingsRow icon={Eye} title="Preview lock screen" subtitle="See how the lock screen looks" onPress={() => router.push("/lock-preview" as any)} testID="settings-preview" />
        </View>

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
                <Text style={styles.googleG}>G</Text>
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
              <Text style={styles.googleG}>G</Text>
              <Text style={styles.googleSignInText}>Continue with Google</Text>
            </Pressable>
            <Pressable style={styles.emailBtn} onPress={() => router.push("/signup")} testID="email-signin-button">
              <Mail size={15} color={COLORS.blue} />
              <Text style={styles.emailBtnText}>OR SIGN IN WITH EMAIL</Text>
            </Pressable>
            {Platform.OS === "web" && (
              <Text style={styles.captionMono}>
                Google Sign-In requires a native Android build. Use the Publish button to test it on your device.
              </Text>
            )}
            {linkedEmail && (
              <Text style={styles.legacyText}>Legacy email link: {linkedEmail}</Text>
            )}
          </View>
        )}

        {/* EMAIL LINK (LEGACY) */}
        {!session && (
          <>
            <SectionTitle>EMAIL LINK (LEGACY)</SectionTitle>
            <View style={styles.accountCard}>
              <Text style={styles.accountInfo}>Prefer just an email? Link one for premium restore.</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor={COLORS.secondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                style={styles.input}
                testID="email-input"
              />
              <Pressable style={[styles.primaryBtn, !email.includes("@") && { opacity: 0.5 }]} onPress={linkEmail} disabled={!email.includes("@")} testID="link-email-button">
                <Text style={styles.primaryBtnText}>LINK EMAIL</Text>
              </Pressable>
            </View>
          </>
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
        <View style={styles.card}>
          {pushPerm !== "granted" ? (
            <SettingsRow
              icon={Bell}
              title="Enable notifications"
              subtitle="Get lock reminders, streak milestones, and trial alerts."
              color={COLORS.orange}
              onPress={async () => {
                const r = await registerPush();
                await refreshPushState();
                if (!r.ok && r.reason === "unavailable_in_preview") {
                  Alert.alert("Not available in preview", "Push notifications only work on a real Android device after publishing.");
                }
              }}
              testID="enable-notifications-button"
            />
          ) : (
            <>
              <ToggleRow
                icon={Bell}
                title="Lock reminders"
                subtitle="Nudges before / after a scheduled lock"
                color={COLORS.orange}
                value={pushSettings?.lock_reminders ?? true}
                onValueChange={async (v) => {
                  setPushSettings((s) => ({ ...(s ?? {} as PushSettings), lock_reminders: v }));
                  try { const did = await getOrCreateDeviceId(); await api.pushSettingsUpdate(did, { lock_reminders: v }); } catch { refreshPushState(); }
                }}
              />
              <View style={styles.separator} />
              <ToggleRow
                icon={Flame}
                title="Streak & habit nudges"
                subtitle="Milestones like 7-day streaks"
                color={COLORS.red}
                value={pushSettings?.streak_nudges ?? true}
                onValueChange={async (v) => {
                  setPushSettings((s) => ({ ...(s ?? {} as PushSettings), streak_nudges: v }));
                  try { const did = await getOrCreateDeviceId(); await api.pushSettingsUpdate(did, { streak_nudges: v }); } catch { refreshPushState(); }
                }}
              />
              <View style={styles.separator} />
              <ToggleRow
                icon={CreditCard}
                title="Trial & billing"
                subtitle="Trial ending soon, renewal reminders"
                color={COLORS.purple}
                value={pushSettings?.trial_reminders ?? true}
                onValueChange={async (v) => {
                  setPushSettings((s) => ({ ...(s ?? {} as PushSettings), trial_reminders: v }));
                  try { const did = await getOrCreateDeviceId(); await api.pushSettingsUpdate(did, { trial_reminders: v }); } catch { refreshPushState(); }
                }}
              />
              <View style={styles.separator} />
              <ToggleRow
                icon={Megaphone}
                title="News & updates"
                subtitle="Feature drops, tips, occasional offers"
                color="#355A91"
                value={pushSettings?.promotional ?? true}
                onValueChange={async (v) => {
                  setPushSettings((s) => ({ ...(s ?? {} as PushSettings), promotional: v }));
                  try { const did = await getOrCreateDeviceId(); await api.pushSettingsUpdate(did, { promotional: v }); } catch { refreshPushState(); }
                }}
              />
            </>
          )}
        </View>

        {/* PRIVACY */}
        <SectionTitle>PRIVACY</SectionTitle>
        <View style={styles.card}>
          <ToggleRow
            icon={ChartNoAxesColumn}
            title="Anonymous analytics"
            subtitle="IronLock collects anonymous usage data to improve the app — screen views, feature usage, and lock session outcomes. Identified only by a random device ID. No content, no location, no PII."
            color={COLORS.blue}
            value={analyticsOn}
            onValueChange={toggleAnalytics}
          />
          <View style={styles.separator} />
          <SettingsRow
            icon={SlidersHorizontal}
            title="Ad privacy choices"
            subtitle="Manage or withdraw consent for personalized rewarded ads."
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
            onPress={() => { mixpanel.track("privacy_policy_row_tapped"); router.push("/privacy-policy" as any); }}
            testID="privacy-policy-row"
          />
          <View style={styles.separator} />
          <SettingsRow
            icon={Trash2}
            title="Delete my data"
            subtitle="Permanently erase all data tied to this device from our servers."
            danger
            onPress={requestDelete}
            testID="delete-my-data-button"
          />
        </View>

        {/* PUSH DEBUG */}
        <SectionTitle>PUSH DEBUG</SectionTitle>
        <View style={styles.card}>
          <SettingsRow
            icon={Bug}
            title={diagBusy ? "Checking…" : "Check FCM registration"}
            subtitle="Verify push notification setup"
            color={COLORS.text}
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
        </View>

        {/* MIXPANEL DEBUG */}
        <SectionTitle>MIXPANEL DEBUG</SectionTitle>
        <View style={styles.card}>
          <SettingsRow
            icon={ChartNoAxesColumn}
            title={mpBusy ? "Sending test event…" : "Send Mixpanel test event"}
            subtitle="Test event for analytics"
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
        </View>

        {/* SUPPORT */}
        <SectionTitle>SUPPORT</SectionTitle>
        <View style={styles.card}>
          <SettingsRow icon={Star} title="Rate IronLock" subtitle="Enjoying the app? Leave us a review." onPress={() => { void rateFromSettings(); }} testID="rate-app-button" />
          <View style={styles.separator} />
          <SettingsRow icon={Lightbulb} title="Suggestions & feedback" subtitle="Ideas, bugs, or just say hi." color={COLORS.orange} onPress={() => { mixpanel.track("feedback_row_tapped"); router.push("/feedback" as any); }} testID="feedback-row" />
          <View style={styles.separator} />
          <SettingsRow icon={Mail} title="Contact Support" subtitle={SUPPORT_EMAIL} onPress={() => openSupportEmail({ subject: "IronLock Support Request", deviceId })} testID="contact-support-button" />
          <View style={styles.separator} />
          <SettingsRow
            icon={Bug}
            title="Report a bug"
            color={COLORS.text}
            onPress={() => openSupportEmail({
              subject: "IronLock — Report a Bug",
              body: "Describe the bug:\n\nSteps to reproduce:\n1.\n2.\n3.\n\nWhat you expected:\n\nWhat happened instead:\n",
              deviceId,
            })}
            testID="report-bug-button"
          />
        </View>

        <Text style={styles.footer}>IronLock · v1.0 · Stay the course.</Text>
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
  googleBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 16, backgroundColor: "#F1F6FF" },
  googleG: { fontWeight: "900", color: "#4285F4", fontSize: 14 },
  googleText: { fontSize: 10, fontWeight: "700", color: COLORS.text },
  accountInfo: { fontSize: 12, color: COLORS.secondary, lineHeight: 18, marginTop: 13 },
  signOutButton: { marginTop: 13, minHeight: 43, borderRadius: 24, backgroundColor: COLORS.redLight, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  signOutText: { fontSize: 13, color: COLORS.red, fontWeight: "800" },
  googleSignInBtn: { marginTop: 14, minHeight: 46, borderRadius: 24, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10 },
  googleSignInText: { fontSize: 14, color: COLORS.navy, fontWeight: "700" },
  emailBtn: { marginTop: 10, minHeight: 44, borderRadius: 24, backgroundColor: COLORS.blueLight, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  emailBtnText: { fontSize: 12, color: COLORS.blue, fontWeight: "800", letterSpacing: 1 },
  captionMono: { color: COLORS.secondary, fontSize: 11, marginTop: 10, lineHeight: 16 },
  legacyText: { color: COLORS.secondary, fontSize: 11, marginTop: 10 },
  input: { marginTop: 12, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.border, color: COLORS.navy, padding: 12, borderRadius: 14, fontSize: 14 },
  primaryBtn: { marginTop: 12, minHeight: 44, borderRadius: 24, backgroundColor: COLORS.blue, alignItems: "center", justifyContent: "center" },
  primaryBtnText: { color: COLORS.white, fontWeight: "800", letterSpacing: 1.2, fontSize: 12 },
  deviceCard: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: COLORS.white, borderRadius: 19, padding: 13, borderWidth: 1, borderColor: COLORS.border },
  deviceId: { fontSize: 10.5, color: COLORS.blue, marginTop: 5 },
  copyButton: { padding: 6 },
  toggleRow: { flexDirection: "row", alignItems: "center", minHeight: 63, paddingVertical: 10, paddingHorizontal: 12, gap: 10 },
  toggleIcon: { width: 28, alignItems: "center", justifyContent: "center" },
  switch: { transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] },
  debugBox: { paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  debugText: { color: COLORS.text, fontSize: 12, lineHeight: 17 },
  debugBold: { fontWeight: "700", color: COLORS.navy },
  mono: { fontFamily: Platform.OS === "ios" ? "Courier" : "monospace", fontSize: 11 },
  footer: { textAlign: "center", color: COLORS.secondary, fontSize: 12, marginTop: 24, marginBottom: 8 },
});
