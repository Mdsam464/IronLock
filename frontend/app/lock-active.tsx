import { useCallback, useState } from "react";
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useActiveLock } from "@/src/hooks/useActiveLock";
import { useLockCompletion } from "@/src/hooks/useLockCompletion";
import { ActiveLockArtwork } from "@/src/components/active-lock/ActiveLockArtwork";
import { ActiveLockRules } from "@/src/components/active-lock/ActiveLockRules";
import { C, Note, PrimaryButton, Sheet, TextAction } from "@/src/screens/onboarding/ui";

export default function LockActive() {
  const router = useRouter();
  const complete = useLockCompletion();
  const lock = useActiveLock(complete);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [sealedOpen, setSealedOpen] = useState(false);
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => { if (lock.session) { setSealedOpen(true); return true; } return false; });
    return () => listener.remove();
  }, [lock.session]));

  return <>
    <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
    <SafeAreaView testID="lock-active-screen" style={styles.root} edges={["top", "bottom"]}>
      <StatusBar style="dark" />
      {!lock.session || lock.finishing ? <View style={styles.state}>
        {(!lock.error || lock.syncing) && <ActivityIndicator testID="active-lock-loading" size="large" color={C.blue} />}
        <Text testID="active-lock-state-message" style={styles.stateText}>{lock.finishing ? "Lock complete. Returning to your Vault…" : lock.error ? "Your lock status could not be verified." : "Checking your active lock…"}</Text>
        {!!lock.error && <><Note testID="active-lock-error" danger>{lock.error}</Note><PrimaryButton testID="active-lock-status-retry" title="Retry server sync" busy={lock.syncing} onPress={() => void lock.refresh()} /></>}
      </View> : <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {!!lock.error && <View style={styles.warning}><Note testID="active-lock-sync-error" danger>{lock.error}</Note><TextAction testID="active-lock-retry" title="Retry sync" onPress={() => void lock.refresh()} disabled={lock.syncing} /></View>}
        <ActiveLockArtwork session={lock.session} remaining={lock.remaining} progress={lock.progress} quote={lock.quote} offline={!!lock.error} clockShift={lock.clockShift}
          onBrowser={() => router.push("/safe-browser")}
          onRules={() => setRulesOpen(true)}
          onFocus={() => router.push("/(tabs)/stats")}
          onSettings={() => router.push("/(tabs)/settings")}
          onSealed={() => setSealedOpen(true)} />
        <TextAction testID="active-lock-impulse-break" title="Take an impulse break" onPress={() => router.push({ pathname: "/impulse-break", params: { source: "ondemand" } })} />
      </ScrollView>}
      <ActiveLockRules session={lock.session} visible={rulesOpen} onClose={() => setRulesOpen(false)} />
      <Sheet title="The Vault is Sealed" visible={sealedOpen} onClose={() => setSealedOpen(false)}>
        <Text testID="active-lock-sealed-explanation" style={styles.explanation}>You committed to this lock. Its duration cannot be reduced here. The countdown uses the server’s remaining time and elapsed-time ticks, not your device’s clock. Only a confirmed inactive server status ends this screen’s lock flow.</Text>
        {lock.clockShift && <Note testID="active-lock-clock-event">A device clock change was detected during this session. It did not shorten the displayed countdown.</Note>}
        <PrimaryButton testID="active-lock-sealed-dismiss" title="I understand" onPress={() => setSealedOpen(false)} />
      </Sheet>
    </SafeAreaView>
  </>;
}
const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: "#EEF6FF" }, scroll: { flexGrow: 1, alignItems: "center", paddingBottom: 8 }, state: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 18 }, stateText: { color: C.navy, fontSize: 17, textAlign: "center", lineHeight: 24 }, warning: { paddingHorizontal: 20, width: "100%", maxWidth: 480 }, explanation: { color: C.text, fontSize: 15, lineHeight: 23, marginBottom: 12 } });