import { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, Alert, Image, Platform, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, typography, space, radii } from "@/src/lib/theme";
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

export default function SettingsScreen() {
  const router = useRouter();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [premium, setPremium] = useState<{ active: boolean; tier: string | null; status?: string } | null>(null);
  const [email, setEmail] = useState("");
  const [linkedEmail, setLinkedEmail] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  // Check admin status — only visible for Google-linked users on the
  // ADMIN_EMAILS allowlist. Silent failure for anonymous / non-admin users.
  // We refresh on session change AND on every screen focus, so newly-signed-in
  // admins see the dashboard row without having to navigate away and back.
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
  // UMP "Privacy choices" entry-point visibility. Only appears in EU/EEA
  // where GDPR requires an ongoing consent-management surface.
  const [showAdPrivacy, setShowAdPrivacy] = useState(false);
  useEffect(() => {
    void (async () => {
      try { setShowAdPrivacy(await shouldShowPrivacyOptions()); } catch { /* noop */ }
    })();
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
      // Also fire via the SDK (respects consent) — this is the "normal" path
      mixpanel.track("test_from_settings_sdk", { distinct_id });
      // Direct HTTP call — bypasses SDK & consent so we always know if
      // the token itself works from this device's network.
      const fire = await mixpanel.fireTestEventDirect(distinct_id);
      setMpResult({ ok: fire.ok, distinct_id, diag, fire });
    } catch (e: any) {
      Alert.alert("Mixpanel test failed", e?.message || "unknown error");
    } finally {
      setMpBusy(false);
    }
  }, []);
  const refreshPushState = useCallback(async () => {
    try {
      setPushPerm(await getPermissionState());
    } catch {}
    try {
      const did = await getOrCreateDeviceId();
      const r = await api.pushSettingsGet(did);
      setPushSettings(r.push_settings);
    } catch { /* no server settings yet */ }
  }, []);
  useEffect(() => { refreshPushState(); }, [refreshPushState]);
  const [busy, setBusy] = useState(false);
  // Current onboarding intent — drives the Vault CTA ordering and can
  // now be flipped from Settings at any time. Loaded on focus.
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
    // Also refresh admin status on every focus — belt-and-suspenders in case
    // the session-change effect missed it (e.g., app cold-started already
    // signed in, so session state was populated before the effect ran).
    void refreshAdminStatus();
    // Refresh the current onboarding-intent so switching modes from
    // Settings feels instant (and any external mutation is picked up).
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
      // Immediately re-fetch admin status — the newly-minted JWT may
      // resolve to an admin email that was previously anonymous.
      void refreshAdminStatus();
      Alert.alert(
        "Welcome, " + (s.user.name || s.user.email || "friend"),
        "Your IronLock account is now linked to Google. Premium and history will follow you across devices.",
      );
    } catch (e: any) {
      const msg = e?.message || "Sign-in failed";
      if (msg.toLowerCase().includes("cancel")) {
        // silent — user canceled
      } else {
        Alert.alert("Sign-in failed", msg);
      }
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
              // wipe local state too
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

  const Row = ({ icon, label, onPress, value, testID }: any) => (
    <Pressable style={styles.row} onPress={onPress} testID={testID}>
      <Ionicons name={icon} size={22} color={colors.textSecondary} />
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={{ flex: 1 }} />
      {value && <Text style={styles.rowValue}>{value}</Text>}
      <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.brand}>SETTINGS</Text>
        <Text style={styles.subtitle}>Configure IronLock</Text>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>PREMIUM</Text>
          <View style={styles.card}>
            <View style={styles.statusRow}>
              <View>
                <Text style={styles.statusTitle}>
                  {premium?.active
                    ? premium.tier === "lifetime"
                      ? "LIFETIME FREEDOM"
                      : premium.tier === "annual"
                      ? "ANNUAL MASTERY"
                      : "MONTHLY MOMENTUM"
                    : "FREE"}
                </Text>
                <Text style={styles.statusSub}>
                  {premium?.active ? "All features unlocked" : "Upgrade to remove limits"}
                </Text>
              </View>
              {!premium?.active && (
                <Pressable
                  style={styles.upgradeBtn}
                  onPress={() => router.push("/premium" as any)}
                  testID="upgrade-button"
                >
                  <Text style={styles.upgradeBtnText}>UPGRADE</Text>
                </Pressable>
              )}
            </View>
            {/* Manage-subscription row — visible only for active recurring
                subscribers (not lifetime, not free). Deep-links straight
                into Play Store's cancel/pause/change-plan page for THIS
                app and fires `manage_subscription_opened` as a leading
                indicator that gets paired with `subscription_cancelled`
                downstream. */}
            {premium?.active && premium.tier !== "lifetime" && (
              <Pressable
                onPress={() =>
                  openManageSubscription(premium.tier ?? null, "settings")
                }
                testID="manage-subscription"
                style={styles.manageSubRow}
                accessibilityRole="button"
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.manageSubLabel}>Manage subscription</Text>
                  <Text style={styles.manageSubHint}>
                    Cancel, pause, or change plan in Play Store
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
              </Pressable>
            )}
          </View>
        </View>

        {/* ==== MODE — Which mode? ============================================
             Lets the user flip between Trader / Productivity / Both AFTER
             onboarding. Drives Vault CTA ordering. Persisted immediately;
             takes effect on next Vault focus (useFocusEffect refetch). */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>WHICH MODE?</Text>
          <View style={styles.card}>
            <Text style={styles.modeHelp}>
              Tailors the Vault CTAs and future nudges. You can change this any time.
            </Text>
            <View style={styles.modeRow}>
              {([
                { key: "trading", label: "Trading", icon: "trending-up-outline" as const },
                { key: "productivity", label: "Productivity", icon: "briefcase-outline" as const },
                { key: "both", label: "Both", icon: "layers-outline" as const },
              ]).map((opt) => {
                const active = intent === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setUserIntent(opt.key as UserIntent)}
                    style={({ pressed }) => [
                      styles.modeChip,
                      active && styles.modeChipActive,
                      pressed && { opacity: 0.85 },
                    ]}
                    testID={`settings-mode-${opt.key}`}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={16}
                      color={active ? "#FFFFFF" : colors.textSecondary}
                    />
                    <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        {/* ==== OWNER (admin-only) — pinned at the top so admins never miss it.
             Only renders after /api/admin/whoami returns is_admin=true. ==== */}
        {isAdmin && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>OWNER</Text>
            <View style={styles.card}>
              <Pressable
                style={styles.row}
                onPress={() => router.push("/admin" as any)}
                testID="owner-admin-dashboard-button"
              >
                <Ionicons name="shield-checkmark-outline" size={22} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowLabel}>Admin Dashboard</Text>
                  <Text style={styles.rowSub}>Business metrics · Force-update controls</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </Pressable>
              <View style={styles.divider} />
              <Pressable
                style={styles.row}
                onPress={() => router.push("/ad-diagnostics" as any)}
                testID="owner-ad-diagnostics-button"
              >
                <Ionicons name="megaphone-outline" size={22} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowLabel}>AdMob Diagnostics</Text>
                  <Text style={styles.rowSub}>Register test devices · Live event log · Force test ads</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </Pressable>
            </View>
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>LOCK CONFIGURATION</Text>
          <View style={styles.card}>
            <Row icon="ban-outline" label="Blocklist" onPress={() => router.push("/blocklist" as any)} testID="settings-blocklist" />
            <View style={styles.divider} />
            <Row icon="checkmark-circle-outline" label="Whitelist (3 apps)" onPress={() => router.push("/whitelist" as any)} testID="settings-whitelist" />
            <View style={styles.divider} />
            <Row icon="shield-checkmark-outline" label="Permissions center" onPress={() => router.push("/(onboarding)/permissions" as any)} testID="settings-permissions" />
            <View style={styles.divider} />
            <Row icon="eye-outline" label="Preview lock screen" onPress={() => router.push("/lock-preview" as any)} testID="settings-preview" />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>ACCOUNT</Text>
          <View style={styles.card}>
            {session ? (
              <View style={{ padding: space.md, gap: space.sm }}>
                <View style={styles.userRow}>
                  {session.user.picture ? (
                    <Image source={{ uri: session.user.picture }} style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatar, styles.avatarFallback]}>
                      <Ionicons name="person-outline" size={22} color={colors.textSecondary} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.userName} numberOfLines={1}>
                      {session.user.name || "Signed in"}
                    </Text>
                    <Text style={styles.userEmail} numberOfLines={1}>
                      {session.user.email}
                    </Text>
                  </View>
                  <View style={styles.googleBadge}>
                    <Text style={styles.googleBadgeText}>GOOGLE</Text>
                  </View>
                </View>
                <Text style={styles.captionMono}>
                  Your IronLock data will sync across any device signed in with this Google account.
                </Text>
                <Pressable
                  style={[styles.smallBtn, styles.dangerBtn, busy && { opacity: 0.5 }]}
                  onPress={doSignOut}
                  disabled={busy}
                  testID="google-signout-button"
                >
                  <Text style={styles.smallBtnText}>SIGN OUT</Text>
                </Pressable>
              </View>
            ) : (
              <View style={{ padding: space.md, gap: space.sm }}>
                <Text style={styles.statusTitle}>Sign in with Google</Text>
                <Text style={styles.statusSub}>
                  Sync your premium, focus stats, and blocklists across devices.
                </Text>
                <Pressable
                  style={[styles.googleBtn, busy && { opacity: 0.5 }]}
                  onPress={doSignIn}
                  disabled={busy}
                  testID="google-signin-button"
                >
                  <Ionicons name="logo-google" size={18} color="#EA4335" />
                  <Text style={styles.googleBtnText}>Continue with Google</Text>
                </Pressable>
                <Pressable
                  style={[styles.smallBtn, { alignSelf: "stretch", backgroundColor: colors.brandDim }]}
                  onPress={() => router.push("/signup")}
                  testID="email-signin-button"
                >
                  <Ionicons name="mail-outline" size={14} color={colors.brand} />
                  <Text style={[styles.smallBtnText, { color: colors.brand, marginLeft: 6 }]}>
                    OR SIGN IN WITH EMAIL
                  </Text>
                </Pressable>
                {Platform.OS === "web" && (
                  <Text style={styles.captionMono}>
                    Google Sign-In requires a native Android build. Use the Publish button to test it on your device.
                  </Text>
                )}
                {linkedEmail && (
                  <View style={styles.legacyRow}>
                    <Ionicons name="mail-outline" size={12} color={colors.textTertiary} />
                    <Text style={styles.legacyText}>
                      Legacy email link: {linkedEmail}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </View>

        {/* Legacy email link (only when NOT signed in with Google) */}
        {!session && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>EMAIL LINK (LEGACY)</Text>
            <View style={styles.card}>
              <View style={{ padding: space.md, gap: space.sm }}>
                <Text style={styles.statusSub}>
                  Prefer just an email? Link one for premium restore.
                </Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={colors.textTertiary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  style={styles.input}
                  testID="email-input"
                />
                <Pressable
                  style={[styles.smallBtn, !email.includes("@") && { opacity: 0.5 }]}
                  onPress={linkEmail}
                  disabled={!email.includes("@")}
                  testID="link-email-button"
                >
                  <Text style={styles.smallBtnText}>LINK EMAIL</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>DEVICE</Text>
          <View style={styles.card}>
            <View style={{ padding: space.md }}>
              <Text style={styles.statusSub}>Device ID</Text>
              <Text style={styles.deviceId}>{deviceId}</Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>NOTIFICATIONS</Text>
          <View style={styles.card}>
            {pushPerm !== "granted" ? (
              <Pressable
                style={styles.row}
                onPress={async () => {
                  const r = await registerPush();
                  await refreshPushState();
                  if (!r.ok && r.reason === "unavailable_in_preview") {
                    Alert.alert(
                      "Not available in preview",
                      "Push notifications only work on a real Android device after publishing.",
                    );
                  }
                }}
                testID="enable-notifications-button"
              >
                <Ionicons name="notifications-outline" size={22} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowLabel}>Enable notifications</Text>
                  <Text style={styles.rowSub}>
                    Get lock reminders, streak milestones, and trial alerts.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </Pressable>
            ) : (
              <>
                <ToggleRow
                  icon="alarm"
                  label="Lock reminders"
                  sub="Nudges before / after a scheduled lock."
                  value={pushSettings?.lock_reminders ?? true}
                  onChange={async (v) => {
                    setPushSettings((s) => ({ ...(s ?? {} as PushSettings), lock_reminders: v }));
                    try {
                      const did = await getOrCreateDeviceId();
                      await api.pushSettingsUpdate(did, { lock_reminders: v });
                    } catch { refreshPushState(); }
                  }}
                />
                <View style={styles.divider} />
                <ToggleRow
                  icon="flame"
                  label="Streak & habit nudges"
                  sub="Milestones like 7-day streaks."
                  value={pushSettings?.streak_nudges ?? true}
                  onChange={async (v) => {
                    setPushSettings((s) => ({ ...(s ?? {} as PushSettings), streak_nudges: v }));
                    try {
                      const did = await getOrCreateDeviceId();
                      await api.pushSettingsUpdate(did, { streak_nudges: v });
                    } catch { refreshPushState(); }
                  }}
                />
                <View style={styles.divider} />
                <ToggleRow
                  icon="card"
                  label="Trial & billing"
                  sub="Trial ending soon, renewal reminders."
                  value={pushSettings?.trial_reminders ?? true}
                  onChange={async (v) => {
                    setPushSettings((s) => ({ ...(s ?? {} as PushSettings), trial_reminders: v }));
                    try {
                      const did = await getOrCreateDeviceId();
                      await api.pushSettingsUpdate(did, { trial_reminders: v });
                    } catch { refreshPushState(); }
                  }}
                />
                <View style={styles.divider} />
                <ToggleRow
                  icon="megaphone"
                  label="News & updates"
                  sub="Feature drops, tips, occasional offers."
                  value={pushSettings?.promotional ?? true}
                  onChange={async (v) => {
                    setPushSettings((s) => ({ ...(s ?? {} as PushSettings), promotional: v }));
                    try {
                      const did = await getOrCreateDeviceId();
                      await api.pushSettingsUpdate(did, { promotional: v });
                    } catch { refreshPushState(); }
                  }}
                />
              </>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>PRIVACY</Text>
          <View style={styles.card}>
            <View style={styles.toggleRow}>
              <Ionicons name="shield-checkmark-outline" size={22} color={colors.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>Anonymous analytics</Text>
                <Text style={styles.rowSub}>
                  IronLock collects anonymous usage data to improve the app — screen views, feature usage, lock session outcomes. Identified only by a random device ID. No content, no location, no PII. See our privacy policy for details.
                </Text>
              </View>
            </View>
            {/* "Ad privacy choices" — ALWAYS visible so all users (not just
                EU/EEA) have a discoverable entry point for AdMob's consent
                revocation, matching Play Store + AdMob policy requirements.
                Behavior branches by region:
                  * UMP-eligible (EU/EEA): opens Google's CMP form.
                  * Everyone else: shows an alert explaining region status
                    and links to the hosted /ad-consent page for full detail. */}
            <View style={styles.divider} />
            <Pressable
              style={styles.row}
              onPress={async () => {
                try {
                  mixpanel.track("ad_privacy_choices_tapped", { has_form: showAdPrivacy });
                  if (showAdPrivacy) {
                    await showPrivacyOptionsForm();
                    mixpanel.track("ad_privacy_form_opened");
                  } else {
                    // Non-UMP region — surface the same information via a
                    // native alert + link to the public consent page.
                    Alert.alert(
                      "Ad privacy choices",
                      "Rewarded ads in IronLock only show when you tap 'Watch Ad'. Because you're outside the EU/EEA, Google's Consent Management Platform does not require an explicit form for you.\n\nYou can still: (1) reset your advertising ID via Android → Settings → Google → Ads, (2) subscribe to Premium to remove ads entirely, or (3) tap 'Learn more' below for the full picture.",
                      [
                        { text: "Close", style: "cancel" },
                        {
                          text: "Learn more",
                          onPress: () => router.push("/ad-consent" as any),
                        },
                      ],
                    );
                  }
                } catch { /* noop */ }
              }}
              testID="ad-privacy-choices"
            >
              <Ionicons name="options-outline" size={22} color={colors.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>Ad privacy choices</Text>
                <Text style={styles.rowSub}>
                  Manage or withdraw consent for personalized rewarded ads.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              style={styles.row}
              onPress={() => {
                mixpanel.track("privacy_policy_row_tapped");
                router.push("/privacy-policy" as any);
              }}
              testID="privacy-policy-row"
            >
              <Ionicons name="document-text-outline" size={22} color={colors.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>Privacy policy</Text>
                <Text style={styles.rowSub}>
                  What we collect, who we share it with, and how to opt out.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              style={styles.dangerRow}
              onPress={requestDelete}
              testID="delete-my-data-button"
            >
              <Ionicons name="trash-outline" size={22} color={colors.nuclear} />
              <View style={{ flex: 1 }}>
                <Text style={styles.dangerLabel}>Delete my data</Text>
                <Text style={styles.dangerCaption}>
                  Permanently erase all data tied to this device from our servers.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>PUSH DEBUG</Text>
          <View style={styles.card}>
            <Pressable
              style={styles.row}
              onPress={runDiagnostics}
              disabled={diagBusy}
              testID="push-diag-run"
            >
              <Ionicons name="bug-outline" size={22} color={colors.textSecondary} />
              <Text style={styles.rowLabel}>{diagBusy ? "Checking…" : "Check FCM registration"}</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            {diag && (
              <>
                <View style={styles.divider} />
                <View style={{ paddingVertical: space.sm, gap: 4 }}>
                  <Text style={styles.rowSub}>Module available: <Text style={{ fontWeight: "600" }}>{String(diag.available)}</Text></Text>
                  <Text style={styles.rowSub}>Physical device: <Text style={{ fontWeight: "600" }}>{String(diag.isPhysicalDevice)}</Text></Text>
                  <Text style={styles.rowSub}>Permission: <Text style={{ fontWeight: "600" }}>{diag.permission}</Text></Text>
                  {diag.tokenError && (
                    <Text style={[styles.rowSub, { color: colors.nuclear }]}>Error: {diag.tokenError}</Text>
                  )}
                </View>
                {diag.token ? (
                  <>
                    <View style={styles.divider} />
                    <Pressable
                      style={styles.row}
                      onPress={() => copyToken(diag.token!)}
                      onLongPress={() => copyToken(diag.token!)}
                      testID="push-diag-copy-token"
                    >
                      <Ionicons name="copy-outline" size={22} color={colors.brand} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowLabel}>Copy FCM token</Text>
                        <Text style={styles.rowSub} numberOfLines={2} ellipsizeMode="middle">
                          {diag.token}
                        </Text>
                      </View>
                    </Pressable>
                  </>
                ) : (
                  <View style={{ paddingVertical: space.xs }}>
                    <Text style={[styles.rowSub, { color: colors.nuclear }]}>
                      No FCM token yet. Grant notification permission and reopen the app.
                    </Text>
                  </View>
                )}
              </>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>MIXPANEL DEBUG</Text>
          <View style={styles.card}>
            <Pressable
              style={styles.row}
              onPress={runMixpanelTest}
              disabled={mpBusy}
              testID="mp-diag-run"
            >
              <Ionicons name="analytics-outline" size={22} color={colors.brand} />
              <Text style={styles.rowLabel}>
                {mpBusy ? "Sending test event…" : "Send Mixpanel test event"}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            {mpResult && (
              <>
                <View style={styles.divider} />
                <View style={{ paddingVertical: space.sm, gap: 4 }}>
                  <Text style={styles.rowSub}>
                    Result: <Text style={{ fontWeight: "700", color: mpResult.ok ? colors.safe : colors.nuclear }}>
                      {mpResult.ok ? "✅ Accepted by Mixpanel" : "❌ Rejected"}
                    </Text>
                  </Text>
                  <Text style={styles.rowSub}>Token: <Text style={{ fontWeight: "600" }}>{mpResult.diag.token_masked}</Text> (source: {mpResult.diag.token_source})</Text>
                  <Text style={styles.rowSub}>Server: <Text style={{ fontFamily: "monospace", fontSize: 11 }}>{mpResult.diag.server_url}</Text></Text>
                  <Text style={styles.rowSub}>Native module: <Text style={{ fontWeight: "600" }}>{String(mpResult.diag.native_module_loaded)}</Text></Text>
                  <Text style={styles.rowSub}>SDK initialized: <Text style={{ fontWeight: "600" }}>{String(mpResult.diag.initialized)}</Text></Text>
                  <Text style={styles.rowSub}>Platform: <Text style={{ fontWeight: "600" }}>{mpResult.diag.platform}</Text></Text>
                  {mpResult.fire?.http_status !== undefined && (
                    <Text style={styles.rowSub}>HTTP: <Text style={{ fontWeight: "600" }}>{mpResult.fire.http_status}</Text> body=<Text style={{ fontFamily: "monospace" }}>{mpResult.fire.body}</Text></Text>
                  )}
                  {mpResult.fire?.error && (
                    <Text style={[styles.rowSub, { color: colors.nuclear }]}>Error: {mpResult.fire.error}</Text>
                  )}
                </View>
                <View style={styles.divider} />
                <Pressable
                  style={styles.row}
                  onPress={async () => {
                    await Clipboard.setStringAsync(mpResult.distinct_id);
                    Alert.alert("Copied", `distinct_id: ${mpResult.distinct_id}\n\nOpen Mixpanel → Live View and filter by this ID to see the test event.`);
                  }}
                  testID="mp-diag-copy-distinct-id"
                >
                  <Ionicons name="copy-outline" size={22} color={colors.brand} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowLabel}>Copy distinct_id</Text>
                    <Text style={styles.rowSub} numberOfLines={1} ellipsizeMode="middle">{mpResult.distinct_id}</Text>
                  </View>
                </Pressable>
                {!mpResult.diag.native_module_loaded && (
                  <>
                    <View style={styles.divider} />
                    <View style={{ paddingVertical: space.sm, backgroundColor: colors.warn + "22", borderRadius: radii.md, padding: space.sm }}>
                      <Text style={[styles.rowSub, { color: colors.warn, fontWeight: "700" }]}>
                        ⚠ Native module not loaded
                      </Text>
                      <Text style={styles.rowSub}>
                        {"The mixpanel-react-native native module failed to link. Events fall back to console-log only. Make sure this build was generated with the latest package.json (mixpanel-react-native@3.6.0)."}
                      </Text>
                    </View>
                  </>
                )}
              </>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>SUPPORT</Text>
          <View style={styles.card}>
            <Pressable
              style={styles.row}
              onPress={() => { void rateFromSettings(); }}
              testID="rate-app-button"
            >
              <Ionicons name="star-outline" size={22} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>Rate IronLock</Text>
                <Text style={styles.supportSub}>Enjoying the app? Leave us a review.</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              style={styles.row}
              onPress={() => {
                mixpanel.track("feedback_row_tapped");
                router.push("/feedback" as any);
              }}
              testID="feedback-row"
            >
              <Ionicons name="bulb-outline" size={22} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>Suggestions &amp; feedback</Text>
                <Text style={styles.supportSub}>Ideas, bugs, or just say hi.</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              style={styles.row}
              onPress={() =>
                openSupportEmail({
                  subject: "IronLock Support Request",
                  deviceId,
                })
              }
              testID="contact-support-button"
            >
              <Ionicons name="mail-outline" size={22} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>Contact Support</Text>
                <Text style={styles.supportSub}>{SUPPORT_EMAIL}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
            <View style={styles.divider} />
            <Pressable
              style={styles.row}
              onPress={() =>
                openSupportEmail({
                  subject: "IronLock — Report a Bug",
                  body:
                    "Describe the bug:\n\nSteps to reproduce:\n1.\n2.\n3.\n\nWhat you expected:\n\nWhat happened instead:\n",
                  deviceId,
                })
              }
              testID="report-bug-button"
            >
              <Ionicons name="bug-outline" size={22} color={colors.textSecondary} />
              <Text style={styles.rowLabel}>Report a bug</Text>
              <View style={{ flex: 1 }} />
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </Pressable>
          </View>
        </View>

        <Text style={styles.footer}>IronLock · v1.0 · Stay the course.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

// Small internal Switch row. Kept as a plain component so any parent that
// wants a labeled toggle in Settings can drop it in — no need to duplicate
// icon + label + Switch styling for every new preference.
function ToggleRow({
  icon,
  label,
  sub,
  value,
  onChange,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <Ionicons name={icon} size={22} color={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        {!!sub && <Text style={styles.rowSub}>{sub}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.border, true: colors.brand }}
        thumbColor="#fff"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: space.lg, paddingBottom: space.xxl },
  brand: { ...typography.label, color: colors.textPrimary, fontSize: 13, letterSpacing: 3 },
  subtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 4, marginBottom: space.lg },
  section: { marginBottom: space.md },
  sectionLabel: { ...typography.label, color: colors.textSecondary, marginBottom: space.sm },
  modeHelp: {
    ...typography.caption,
    color: colors.textSecondary,
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.sm,
    lineHeight: 16,
  },
  modeRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: space.md,
    paddingBottom: space.md,
    paddingTop: 2,
  },
  modeChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 40,
  },
  modeChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  modeChipText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  modeChipTextActive: {
    color: "#FFFFFF",
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    overflow: "hidden",
  },
  statusRow: {
    padding: space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusTitle: { color: colors.textPrimary, fontWeight: "800", letterSpacing: 1.5, fontSize: 14 },
  statusSub: { color: colors.textSecondary, fontSize: 12, marginTop: 4 },
  upgradeBtn: { backgroundColor: colors.brand, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.pill },
  upgradeBtnText: { color: colors.bg, fontWeight: "800", fontSize: 11, letterSpacing: 1.5 },
  manageSubRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 14,
    marginTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  manageSubLabel: { color: colors.text, fontWeight: "700", fontSize: 14 },
  manageSubHint: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  row: { flexDirection: "row", alignItems: "center", padding: space.md, gap: space.sm },
  rowLabel: { color: colors.textPrimary, fontSize: 14 },
  rowValue: { color: colors.textSecondary, fontSize: 12, marginRight: 6 },
  divider: { height: 1, backgroundColor: colors.border },
  linkedEmail: { color: colors.brand, fontFamily: "monospace", marginTop: 4, fontSize: 13 },
  captionMono: { color: colors.textTertiary, fontSize: 11, marginTop: 6 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    padding: 12,
    borderRadius: radii.sm,
    fontFamily: "monospace",
    fontSize: 14,
  },
  smallBtn: { backgroundColor: colors.brand, paddingVertical: 12, alignItems: "center", borderRadius: radii.pill },
  smallBtnText: { color: colors.bg, fontWeight: "800", letterSpacing: 1.5, fontSize: 12 },
  deviceId: { color: colors.brand, fontFamily: "monospace", marginTop: 4, fontSize: 12 },
  dangerRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: space.md,
    gap: space.md,
  },
  dangerLabel: { color: colors.nuclear, fontWeight: "700", fontSize: 14 },
  dangerCaption: { color: colors.textSecondary, fontSize: 11, marginTop: 4 },
  footer: { ...typography.caption, color: colors.textTertiary, textAlign: "center", marginTop: space.xl },
  // Google sign-in card
  userRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  userName: { color: colors.textPrimary, fontWeight: "800", fontSize: 15 },
  userEmail: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  googleBadge: { backgroundColor: colors.brandDim, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.borderActive },
  googleBadgeText: { color: colors.brand, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  googleBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12,
    paddingVertical: 14, borderRadius: radii.pill, backgroundColor: "#FFFFFF",
    borderWidth: 1, borderColor: colors.borderSubtle,
  },
  googleBtnText: { color: colors.textPrimary, fontWeight: "700", fontSize: 14 },
  dangerBtn: { backgroundColor: colors.nuclearDim },
  legacyRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  legacyText: { color: colors.textTertiary, fontSize: 11 },
  supportSub: { color: colors.textTertiary, fontSize: 11, marginTop: 2, fontFamily: "monospace" },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  rowSub: { color: colors.textTertiary, fontSize: 11, marginTop: 2, lineHeight: 15 },
});
