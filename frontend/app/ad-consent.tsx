// Public "Ad consent revocation" page — required by Google AdMob's
// Privacy & Messaging configuration. Users can be linked here from:
//   - AdMob's UMP form (as the "manage preferences" URL)
//   - The Play Store listing → Privacy section
//   - Anywhere we need a stable public URL to explain how ad consent
//     works and how to withdraw it.
//
// Route: /ad-consent — served by Expo Router web export.
// Same visual language as /data-deletion.tsx for consistency.
import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
  Alert,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack } from "expo-router";

import { colors, typography, space, radii } from "@/src/lib/theme";
import { showPrivacyOptionsForm } from "@/src/ads/consent";
import { SUPPORT_EMAIL } from "@/src/lib/support";

export default function AdConsentPage() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const openInAppForm = async () => {
    setStatus(null);
    setBusy(true);
    try {
      if (Platform.OS === "web") {
        setStatus({
          ok: false,
          msg: "This button only works inside the IronLock Android app. Open IronLock → Settings → Privacy → Ad privacy choices.",
        });
        return;
      }
      await showPrivacyOptionsForm();
      setStatus({
        ok: true,
        msg: "Ad consent preferences updated. Close and reopen IronLock for the change to take full effect.",
      });
    } catch (e: any) {
      setStatus({ ok: false, msg: e?.message || "Could not open the consent form." });
    } finally {
      setBusy(false);
    }
  };

  const emailUs = () => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
      "Ad consent withdrawal — IronLock",
    )}&body=${encodeURIComponent(
      "Hi IronLock team,\n\nI would like to withdraw my consent to ad personalization and receive only non-personalized ads (or no ads at all if I have Premium).\n\nMy device ID (Settings → Device in the app):\n",
    )}`;
    Linking.openURL(url).catch(() =>
      Alert.alert("No mail app found", `Please email us at ${SUPPORT_EMAIL}`),
    );
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: "Ad Consent · IronLock" }} />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.brand}>IRONLOCK</Text>
          <Text style={styles.h1}>Ad personalization &amp; consent</Text>
          <Text style={styles.body}>
            IronLock uses Google AdMob to show <Text style={styles.bold}>rewarded ads only</Text> —
            never banner, interstitial, or in-feed ads. Ads are shown only when a
            free-tier user taps “Watch Ad” to earn Hard Lock time. Premium
            subscribers never see ads.
          </Text>

          <Text style={styles.h2}>WHAT DATA IS SHARED WITH ADMOB</Text>
          <View style={styles.list}>
            {[
              "Approximate coarse location derived from your IP address (never GPS).",
              "Your device's advertising ID (Android's resettable, non-PII identifier).",
              "Standard device information (OS version, screen size, language).",
              "Anonymous IronLock device ID (used only for reward server-side verification).",
            ].map((item) => (
              <View key={item} style={styles.listRow}>
                <Text style={styles.listBullet}>·</Text>
                <Text style={styles.listText}>{item}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.muted}>
            IronLock does <Text style={styles.bold}>not</Text> share your name, email,
            contacts, GPS location, browsing history, or the content of any app you
            use — with AdMob or anyone else.
          </Text>

          <Text style={styles.h2}>HOW TO WITHDRAW OR CHANGE CONSENT</Text>
          <View style={styles.card}>
            <Text style={styles.rowLabel}>Option A — Inside the app (recommended)</Text>
            <Text style={styles.rowSub}>
              Open IronLock → Settings → Privacy → Ad privacy choices. This opens
              Google&apos;s Consent Management Platform form and applies your choice
              immediately. If you&apos;re viewing this page from the app, tap below:
            </Text>
            <Pressable
              style={[styles.btn, busy && { opacity: 0.6 }]}
              onPress={openInAppForm}
              disabled={busy}
              testID="ad-consent-open-form"
            >
              <Text style={styles.btnText}>
                {busy ? "OPENING…" : "OPEN AD CONSENT FORM"}
              </Text>
            </Pressable>
            {status && (
              <View
                style={[styles.statusBox, status.ok ? styles.statusOk : styles.statusErr]}
              >
                <Text
                  style={[
                    styles.statusText,
                    status.ok ? styles.statusOkText : styles.statusErrText,
                  ]}
                >
                  {status.msg}
                </Text>
              </View>
            )}

            <View style={styles.divider} />

            <Text style={styles.rowLabel}>Option B — Reset via Android settings</Text>
            <Text style={styles.rowSub}>
              Android → Settings → Google → Ads → Reset advertising ID. This
              disconnects future ad requests from your prior activity across all
              apps on the device.
            </Text>

            <View style={styles.divider} />

            <Text style={styles.rowLabel}>Option C — Remove ads entirely</Text>
            <Text style={styles.rowSub}>
              Subscribe to IronLock Premium (Monthly / Annual / Lifetime).
              Premium users never see any ads. Manage in Play Store →
              Subscriptions → IronLock.
            </Text>

            <View style={styles.divider} />

            <Text style={styles.rowLabel}>Option D — Contact us</Text>
            <Text style={styles.rowSub}>
              If none of the above works for you, email us and we will process
              your withdrawal manually within 30 days.
            </Text>
            <Pressable style={styles.btnOutline} onPress={emailUs} testID="ad-consent-email">
              <Text style={styles.btnOutlineText}>EMAIL {SUPPORT_EMAIL}</Text>
            </Pressable>
          </View>

          <Text style={styles.h2}>YOUR LEGAL RIGHTS</Text>
          <Text style={styles.body}>
            Under GDPR, UK-GDPR, and India&apos;s DPDP Act you have the right to
            withdraw consent to ad personalization at any time without affecting
            the lawfulness of processing based on consent before its withdrawal.
            Withdrawing consent does <Text style={styles.bold}>not</Text> disable
            IronLock&apos;s core lock functionality — it only changes whether ads are
            personalized or non-personalized (the &quot;Watch Ad&quot; reward feature still
            works with non-personalized ads).
          </Text>

          <Text style={styles.body}>
            For the full picture of what data we collect and how, see our
            <Text style={styles.link} onPress={() => Linking.openURL("/privacy-policy").catch(() => {})}>
              {" "}Privacy Policy
            </Text>
            .
          </Text>

          <Text style={[styles.muted, { marginTop: space.xl }]}>
            Last updated: 10 August 2026 · Publisher: TouchstoneLabs · Contact:{" "}
            <Text style={styles.link} onPress={emailUs}>
              {SUPPORT_EMAIL}
            </Text>
          </Text>
        </ScrollView>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: {
    padding: space.lg,
    paddingBottom: space.xxl,
    maxWidth: 640,
    width: "100%",
    alignSelf: "center",
  },
  brand: {
    ...typography.label,
    color: colors.brand,
    fontSize: 13,
    letterSpacing: 3,
  },
  h1: {
    ...typography.h1,
    color: colors.textPrimary,
    marginTop: 8,
    marginBottom: space.sm,
  },
  h2: {
    ...typography.label,
    color: colors.textSecondary,
    marginTop: space.xl,
    marginBottom: space.sm,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  body: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: space.md,
    lineHeight: 21,
  },
  bold: {
    color: colors.textPrimary,
    fontWeight: "700",
  },
  link: {
    color: colors.brand,
    textDecorationLine: "underline",
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    borderRadius: radii.sm,
  },
  rowLabel: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    marginTop: space.sm,
    marginBottom: 4,
  },
  rowSub: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: space.sm,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: space.md,
  },
  btn: {
    backgroundColor: colors.brand,
    paddingVertical: 14,
    alignItems: "center",
    borderRadius: radii.sm,
    marginTop: space.sm,
  },
  btnText: {
    color: colors.bg,
    fontWeight: "800",
    letterSpacing: 1.5,
    fontSize: 12,
  },
  btnOutline: {
    borderWidth: 1,
    borderColor: colors.brand,
    paddingVertical: 12,
    alignItems: "center",
    borderRadius: radii.sm,
    marginTop: space.sm,
  },
  btnOutlineText: {
    color: colors.brand,
    fontWeight: "700",
    letterSpacing: 1,
    fontSize: 12,
  },
  statusBox: {
    marginTop: space.md,
    padding: space.md,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  statusOk: {
    backgroundColor: colors.safeDim,
    borderColor: "rgba(74,222,128,0.4)",
  },
  statusErr: {
    backgroundColor: colors.nuclearDim,
    borderColor: "rgba(255,51,51,0.4)",
  },
  statusText: { fontSize: 13, lineHeight: 19 },
  statusOkText: { color: colors.safe },
  statusErrText: { color: colors.nuclear },
  list: {
    marginBottom: space.md,
  },
  listRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 6,
  },
  listBullet: {
    color: colors.brand,
    fontWeight: "800",
    fontSize: 16,
  },
  listText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    flex: 1,
  },
  muted: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: space.md,
  },
});
