// /impulse-break — full-screen intentional interruption.
//
// Opened:
//   • on-demand from the Smart Trading Lock hub / active-lock screen
//   • (on a real Android build) deep-linked by the native blocker when a
//     sealed trading app is launched — pass ?source=native&open=1
//
// "Open anyway" is offered only when there is NO active lock and Strict Mode
// is OFF (per the user's choice). During a lock or Strict Mode it stays a
// purely reflective pause.
import { useCallback, useState } from "react";
import { View, StyleSheet, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, space } from "@/src/lib/theme";
import ImpulseBreak, { type OpenBlockReason } from "@/src/components/ImpulseBreak";
import {
  loadSmartConfig,
  buildRuleReminders,
  brokerName,
} from "@/src/lib/smart-trading";
import { loadRegion, getRegionInfo } from "@/src/lib/market-hours";
import { api } from "@/src/lib/api";
import native from "@/src/lib/native-bridge";
import { getOrCreateDeviceId } from "@/src/lib/device";

export default function ImpulseBreakScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ seconds?: string; site?: string; source?: string; open?: string }>();
  const [ready, setReady] = useState(false);
  const [seconds, setSeconds] = useState(60);
  const [breathing, setBreathing] = useState(true);
  const [prompts, setPrompts] = useState(true);
  const [rules, setRules] = useState<string[]>([]);
  const [canOpen, setCanOpen] = useState(false);
  const [blockReason, setBlockReason] = useState<OpenBlockReason>(null);

  const siteLabel = params.site
    ? (brokerName(params.site) !== params.site ? brokerName(params.site) : params.site)
    : undefined;

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const cfg = await loadSmartConfig();
        const override = Math.floor(Number(params.seconds));
        const secs = Number.isFinite(override) && override >= 1 && override <= 3600 ? override : cfg.impulseSeconds;

        let marketLabel: string | undefined;
        try {
          const info = await getRegionInfo(await loadRegion());
          marketLabel = info.label;
        } catch { /* optional */ }

        let active = false;
        try {
          const id = await getOrCreateDeviceId();
          active = (await api.lockStatus(id)).active;
        } catch {
          // Fail closed: if we can't verify the lock, don't offer "Open anyway".
          active = true;
        }

        if (!alive) return;
        setSeconds(secs);
        setBreathing(cfg.impulseBreathing);
        setPrompts(cfg.impulsePrompts);
        setRules(buildRuleReminders(cfg, marketLabel));
        // Open-anyway offered only when not locked and not strict.
        const reason: OpenBlockReason = active ? "lock" : cfg.strictMode ? "strict" : null;
        setBlockReason(reason);
        setCanOpen(reason === null);
        setReady(true);
      })();
      return () => { alive = false; };
    }, [params.seconds]),
  );

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)" as any);
  }, [router]);

  // "Open anyway" — only reachable when not locked and not strict. If the pause
  // was triggered by the native broker-app gate, tell native to allow re-entry
  // (sets a grace window + relaunches the broker); otherwise just dismiss.
  const openAnyway = useCallback(() => {
    if (params.source === "native" && params.site) {
      void native.allowImpulseApp(params.site, 90);
    }
    leave();
  }, [params.source, params.site, leave]);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.topBar}>
        <Pressable onPress={leave} hitSlop={12} style={styles.closeBtn} testID="impulse-close">
          <Ionicons name="chevron-down" size={24} color={colors.textSecondary} />
        </Pressable>
      </View>
      {ready && (
        <ImpulseBreak
          seconds={seconds}
          breathing={breathing}
          prompts={prompts}
          rules={rules}
          siteLabel={siteLabel}
          canOpenAnyway={canOpen}
          blockReason={blockReason}
          onReturn={leave}
          onOpenAnyway={openAnyway}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: { height: 40, justifyContent: "center", paddingHorizontal: space.sm },
  closeBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
