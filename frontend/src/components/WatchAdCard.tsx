// WatchAdCard — the free-tier user's alternative to buying Premium.
//
// UX contract:
//   * Only rendered when the user is NOT premium.
//   * Shows a "Watch ad → Unlock 60 min Hard Lock" pressable + the
//     current hard-lock credit balance from the backend.
//   * A small "Get Premium — Remove Ads" pill sits above the button as
//     a persistent upsell CTA (matches user request: option a + c).
//   * Every 3rd successful ad view triggers a full "Tired of ads?"
//     upsell modal that deep-links to the paywall.
//
// Ads are Android-only. On web/Expo Go, the card renders as an
// informational "Coming in a build" state so the layout doesn't jump.

import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { colors, space, radii } from "@/src/lib/theme";
import { api } from "@/src/lib/api";
import { mixpanel } from "@/src/lib/mixpanel";
import { useRewardedAd } from "@/src/ads/useRewardedAd";

interface Props {
  deviceId: string;
  isPremium: boolean;
  /** Called after the backend confirms a credit landed so the parent can
   *  refresh its balance (dashboard shows current bank). Optional. */
  onCredited?: (newBalanceSeconds: number) => void;
}

const AD_VIEW_COUNTER_KEY = "@ironlock/rewarded_ad_views";
const UPSELL_EVERY_N_VIEWS = 3;

function formatMinutes(seconds: number): string {
  if (!seconds || seconds <= 0) return "0 min";
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function WatchAdCard({ deviceId, isPremium, onCredited }: Props) {
  const router = useRouter();
  // `loaded`/`loading` are unused now that preload is deferred — see hook.
  const { show } = useRewardedAd();
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [busy, setBusy] = useState(false);

  // Fetch initial balance
  const refreshBalance = useCallback(async () => {
    if (!deviceId) return;
    try {
      // Use a throwaway nonce lookup just to grab the balance from the same endpoint.
      // Cheaper than adding a new endpoint. The nonce will be "unknown" but the
      // balance field is populated regardless.
      const r = await api.adsRewardStatus(deviceId, "__probe__");
      setCreditBalance(r.hard_lock_credit_seconds || 0);
    } catch { /* first-load 404 is fine */ }
  }, [deviceId]);

  useEffect(() => { void refreshBalance(); }, [refreshBalance]);

  // Poll for credit-landing after showing an ad.
  const pollForCredit = useCallback(
    async (nonce: string, timeoutMs = 20000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        try {
          const r = await api.adsRewardStatus(deviceId, nonce);
          if (r.status === "credited") {
            setCreditBalance(r.hard_lock_credit_seconds || 0);
            onCredited?.(r.hard_lock_credit_seconds || 0);
            return true;
          }
        } catch { /* transient */ }
        await new Promise((res) => setTimeout(res, 1500));
      }
      return false;
    },
    [deviceId, onCredited],
  );

  const bumpViewCounterAndMaybeUpsell = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(AD_VIEW_COUNTER_KEY);
      const next = (parseInt(raw || "0", 10) || 0) + 1;
      await AsyncStorage.setItem(AD_VIEW_COUNTER_KEY, String(next));
      if (next > 0 && next % UPSELL_EVERY_N_VIEWS === 0) {
        // Every 3rd ad view → upsell modal.
        Alert.alert(
          "Tired of watching ads?",
          "Get Premium and unlock unlimited Hard Lock — no ads, ever.",
          [
            {
              text: "Not now",
              style: "cancel",
              onPress: () => mixpanel.track("upsell_ad_streak_dismissed", { views: next }),
            },
            {
              text: "See Premium",
              onPress: () => {
                mixpanel.track("upsell_ad_streak_tapped", { views: next });
                router.push("/paywall" as any);
              },
            },
          ],
          { cancelable: true },
        );
      }
    } catch { /* noop */ }
  }, [router]);

  const handleWatch = useCallback(async () => {
    if (busy) return;
    if (Platform.OS === "web") {
      Alert.alert(
        "Ads unavailable in preview",
        "Rewarded ads only run inside the Android build. Please install the app to try this feature.",
      );
      return;
    }
    // Note: we no longer require `loaded=true` here — the underlying
    // useRewardedAd hook creates a fresh ad on every show() with SSV
    // data baked in. This eliminates the cold-start preload crash
    // surface that Firebase Crashlytics flagged in v1.0.22-1.0.23 and
    // lets us surface a proper error UI if the on-demand load fails.
    setBusy(true);
    mixpanel.track("rewarded_ad_watch_started");
    try {
      // 1. Ask backend for a fresh nonce.
      const claim = await api.adsCreateRewardClaim(deviceId);
      // 2. Show the ad (SSV custom_data = { nonce, device_id }).
      const earned = await show({ nonce: claim.nonce, deviceId });
      if (!earned) {
        mixpanel.track("rewarded_ad_dismissed_early");
        return;
      }
      mixpanel.track("rewarded_ad_earned", { reward_seconds: claim.reward_seconds });
      // 3. Poll backend for SSV callback confirmation.
      const credited = await pollForCredit(claim.nonce);
      if (credited) {
        mixpanel.track("rewarded_ad_credited");
        Alert.alert(
          "Reward unlocked!",
          `+${Math.floor(claim.reward_seconds / 60)} minutes of Hard Lock credit added to your account.`,
        );
        void bumpViewCounterAndMaybeUpsell();
      } else {
        mixpanel.track("rewarded_ad_credit_timeout");
        Alert.alert(
          "Almost there",
          "Your reward is being processed by Google. Check back in a minute — your balance will update.",
        );
      }
    } catch (e: any) {
      mixpanel.track("rewarded_ad_error", { message: String(e?.message).slice(0, 80) });
      Alert.alert("Something went wrong", e?.message || "Please try again.");
    } finally {
      setBusy(false);
    }
  }, [busy, show, deviceId, pollForCredit, bumpViewCounterAndMaybeUpsell]);

  if (isPremium) return null;

  return (
    <View style={styles.card}>
      {/* Header row + balance */}
      <View style={styles.headerRow}>
        <View style={styles.headerIconWrap}>
          <Ionicons name="gift" size={16} color={colors.brand} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Free — try Hard Lock</Text>
          <Text style={styles.headerSubtitle}>
            Watch a short ad → unlock 60 min of Nuclear Hard Lock
          </Text>
        </View>
        {creditBalance > 0 && (
          <View style={styles.balanceChip}>
            <Ionicons name="flash" size={11} color={colors.brand} />
            <Text style={styles.balanceText}>{formatMinutes(creditBalance)}</Text>
          </View>
        )}
      </View>

      {/* Watch-ad button. We deferred preloading (see useRewardedAd for
          why), so the label is always "WATCH AD" — the ad is created
          on-demand when the user taps. `busy` covers both the ad load
          and the SSV polling. */}
      <Pressable
        style={[styles.watchBtn, busy && styles.watchBtnDisabled]}
        onPress={handleWatch}
        disabled={busy}
        testID="watch-ad-button"
      >
        {busy ? (
          <ActivityIndicator color={colors.bg} />
        ) : (
          <>
            <Ionicons name="play-circle" size={18} color={colors.bg} />
            <Text style={styles.watchBtnText}>WATCH AD · UNLOCK 60 MIN</Text>
          </>
        )}
      </Pressable>

      {/* Remove-ads upsell pill */}
      <Pressable
        style={styles.upsellPill}
        onPress={() => {
          mixpanel.track("upsell_remove_ads_tapped");
          router.push("/paywall" as any);
        }}
        testID="remove-ads-pill"
      >
        <Ionicons name="close-circle-outline" size={13} color={colors.brand} />
        <Text style={styles.upsellPillText}>Remove ads · Go Premium</Text>
        <Ionicons name="chevron-forward" size={13} color={colors.brand} />
      </Pressable>

      {/* Consent revocation link — required by AdMob to be visible near
          the point where ads are actually shown, not just buried in
          Settings. Deep-links to the full explanation page. */}
      <Pressable
        style={styles.consentLink}
        onPress={() => {
          mixpanel.track("ad_consent_link_tapped_from_dashboard");
          router.push("/ad-consent" as any);
        }}
        testID="ad-consent-link-dashboard"
      >
        <Text style={styles.consentLinkText}>Ad privacy choices &amp; opt-out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: space.md,
    marginTop: space.md,
    marginBottom: space.md,
    gap: space.sm,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brand + "1A",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.1,
  },
  headerSubtitle: {
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 1,
  },
  balanceChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.brand + "1A",
    borderWidth: 1,
    borderColor: colors.brand + "44",
  },
  balanceText: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  watchBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.brand,
    paddingVertical: 14,
    borderRadius: radii.pill,
  },
  watchBtnDisabled: {
    opacity: 0.55,
  },
  watchBtnText: {
    color: colors.bg,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  upsellPill: {
    flexDirection: "row",
    alignSelf: "center",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: "transparent",
  },
  upsellPillText: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  consentLink: {
    alignSelf: "center",
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  consentLinkText: {
    color: colors.textTertiary,
    fontSize: 10,
    textDecorationLine: "underline",
    letterSpacing: 0.2,
  },
});
