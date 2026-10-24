import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BarChart3, BookOpen, Clock3, Coffee } from "lucide-react-native";
import { loadOnboarding, type OnboardingState } from "@/src/lib/onboarding-store";
import { activateSetupLock } from "@/src/lib/setup-service";
import { GOAL_LABELS, selectedGoals, type Goal, type Setup } from "@/src/lib/setup-model";
import { C, Heading, Note, PrimaryButton, RuleRow, Sheet, Surface, TextAction } from "@/src/screens/onboarding/ui";

const tradeKey = () => { const d = new Date(); return `ironlock.trade-goal.${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export default function MyPlan() {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [premium, setPremium] = useState(false);
  const [focusSession, setFocusSession] = useState<OnboardingState["focusSession"]>();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const [pending, setPending] = useState<{ goal: Goal; minutes: number } | null>(null);
  useFocusEffect(useCallback(() => { void (async () => { const ob = await loadOnboarding(); setSetup(ob.setup ?? null); setFocusSession(ob.focusSession); setCount(Number(await AsyncStorage.getItem(tradeKey())) || 0); setReady(true); })().catch(() => { setError("Could not load your saved plan."); setReady(true); }); }, []));
  const logTrade = async (delta: number) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { const key = tradeKey(); const current = Number(await AsyncStorage.getItem(key)) || 0; const next = Math.max(0, current + delta); await AsyncStorage.setItem(key, String(next)); setCount(next); }
    catch { setError("Could not save your trade count."); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const activate = async () => {
    if (!setup || !pending || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(""); setPremium(false);
    try { await activateSetupLock(setup, true, [pending.goal], pending.minutes); setPending(null); router.replace("/lock-active"); }
    catch (e: unknown) { const err = e as Error & { status?: number }; setPending(null); setError(err.message); setPremium(err.status === 402); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return <SafeAreaView style={styles.root}>
    <TextAction testID="my-plan-back" title="Back to Vault" onPress={() => router.replace("/(tabs)")} />
    <ScrollView contentContainerStyle={styles.content}>
      <Heading testID="my-plan" title="Your focus plan" subtitle="Your saved rules, ready when you are. Locks only start after you confirm." />
      {!ready ? <ActivityIndicator testID="my-plan-loading" color={C.blue} /> : !setup ? <PrimaryButton testID="my-plan-setup" title="Set up your goals" onPress={() => router.push("/setup-rules")} /> : <>
        {selectedGoals(setup).includes("trading") && <Surface>
          <RuleRow testID="daily-trade-goal" icon={BarChart3} title="Daily trade goal" subtitle={`${count} / ${setup.dailyTradeLimit} trades logged today · self-tracked`} />
          <View style={styles.actions}><PrimaryButton testID="log-trade" title="Log a trade" busy={busy} onPress={() => void logTrade(1)} /><TextAction testID="undo-trade" title="Undo one trade" disabled={busy || count === 0} onPress={() => void logTrade(-1)} /></View>
          <RuleRow testID="plan-cooldown" icon={Clock3} title="Take a trading cooldown" subtitle={`${setup.cooldownMinutes} minutes · blocks your selected trading apps`} onPress={() => setPending({ goal: "trading", minutes: setup.cooldownMinutes })} />
          <TextAction testID="plan-smart-trading" title="Open Smart Trading Lock" onPress={() => router.push("/smart-trading-lock")} />
          <TextAction testID="plan-market-hours" title="Open Market Hours lock" onPress={() => router.push("/market-lock")} />
        </Surface>}
        {selectedGoals(setup).filter(g => g !== "trading").map(goal => <Surface key={goal}>
          <RuleRow testID={`plan-${goal}`} icon={BookOpen} title={GOAL_LABELS[goal]} subtitle={`${setup.focusRules[goal].sessionMinutes} min · ${setup.focusRules[goal].blockedApps.length} apps · ${setup.focusRules[goal].blockedWebsites.length} website categories`} />
          <View style={styles.actions}><PrimaryButton testID={`plan-start-${goal}`} title="Start focus session" disabled={busy} onPress={() => setPending({ goal, minutes: setup.focusRules[goal].sessionMinutes })} /></View>
          <RuleRow testID={`plan-break-${goal}`} icon={Coffee} title="Recommended break" subtitle={`${setup.focusRules[goal].breakMinutes} minutes after your session ends. This does not pause a Nuclear Lock.`} />
          {focusSession?.goal === goal && now >= focusSession.endsAt && now < focusSession.endsAt + focusSession.breakMinutes * 60000 && <Note testID={`plan-break-timer-${goal}`}>Your break: {Math.ceil((focusSession.endsAt + focusSession.breakMinutes * 60000 - now) / 1000)} seconds remaining. Take a moment before starting again.</Note>}
        </Surface>)}
        <TextAction testID="my-plan-edit" title="Edit goals & rules" onPress={() => router.push("/setup-rules")} />
      </>}
      {!!error && <Note testID="my-plan-error" danger>{error}</Note>}{premium && <TextAction testID="my-plan-premium" title="View Premium options" onPress={() => router.push("/paywall")} />}
    </ScrollView>
    <Sheet title="Confirm your lock" visible={!!pending} onClose={() => { if (!busy) setPending(null); }}>
      <Text testID="plan-confirm-summary" style={styles.disclosure}>Start a {pending?.minutes}-minute lock for {pending ? GOAL_LABELS[pending.goal] : ""}? Selected apps, external browsers, app stores and device Settings will be restricted. This lock cannot be paused or ended early.</Text>
      <PrimaryButton testID="plan-confirm-lock" title="I agree — activate" onPress={() => void activate()} busy={busy} />
      <TextAction testID="plan-cancel-lock" title="Cancel" disabled={busy} onPress={() => setPending(null)} />
    </Sheet>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: C.bg }, content: { padding: 22, gap: 14 }, actions: { paddingHorizontal: 14, paddingBottom: 8 }, disclosure: { color: C.text, fontSize: 15, lineHeight: 23, marginBottom: 12 } });