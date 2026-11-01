import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, BackHandler, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect } from "expo-router";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { loadOnboarding, saveOnboarding } from "@/src/lib/onboarding-store";
import { defaultSetup, selectedGoals, setupIntent, type FocusGoal, type Setup } from "@/src/lib/setup-model";
import { activateSetupLock, grantExistingTrial, saveAndApplySetup } from "@/src/lib/setup-service";
import { requestProtectionPermission, requiredProtectionReady, useProtectionPermissions, type PermissionKey } from "@/src/lib/setup-permissions";
import { mixpanel } from "@/src/lib/mixpanel";
import { C, Note, PrimaryButton, ProgressHeader, Sheet, TextAction } from "./onboarding/ui";
import { PrimaryGoal, AdditionalGoals } from "./onboarding/GoalScreens";
import { FocusRulesScreen, RulesEditor, TradingRules, type Editor } from "./onboarding/RuleScreens";
import { CommitmentScreen, FirstLockScreen, PERMISSIONS, ProtectionScreen, ReviewScreen } from "./onboarding/ProtectionScreens";
import { CompleteScreen, WelcomeScreen } from "./onboarding/WelcomeComplete";
import { AccessibilityGuideModal } from "@/src/components/onboarding/AccessibilityGuideModal";
import PremiumOnboarding from "./premium/PremiumOnboarding";

export default function IronLockOnboarding({ onComplete, onSignIn, onPremium, editOnly = false }: {
  onComplete: (setup: Setup) => Promise<void>; onSignIn: () => void; onPremium: () => void; editOnly?: boolean;
}) {
  const [setup, setSetup] = useState<Setup>(defaultSetup);
  const [step, setStep] = useState(1);
  const [ready, setReady] = useState(false);
  const [transitionReady, setTransitionReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [premiumNeeded, setPremiumNeeded] = useState(false);
  const [focus, setFocus] = useState<FocusGoal>("study");
  const [editor, setEditor] = useState<Editor>(null);
  const [returnTo, setReturnTo] = useState<number | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [permission, setPermission] = useState<PermissionKey | null>(null);
  const [accGuideOpen, setAccGuideOpen] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  const [lockActivated, setLockActivated] = useState(false);
  const [saved, setSaved] = useState(false);
  const busyRef = useRef(false);
  const { permissions, refresh } = useProtectionPermissions();
  const entrance = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let alive = true;
    void (async () => {
      const ob = await loadOnboarding();
      let initial = editOnly ? ob.setup : ob.setupDraft ?? ob.setup;
      if (!initial) {
        try { const id = await getOrCreateDeviceId(); await api.registerDevice(id); initial = (await api.getOnboardingSetup(id)).setup ?? undefined; } catch { /* new/offline device uses defaults until Save */ }
      }
      if (!alive) return;
      if (initial) { setSetup(initial); setFocus(selectedGoals(initial).find((g): g is FocusGoal => g !== "trading") ?? "study"); }
      const resume = Math.max(1, Math.min(11, ob.draftStep ?? 1));
      setStep(editOnly ? 7 : resume);
      setSaved(!!ob.setup);
      setReady(true);
    })();
    return () => { alive = false; };
  }, [editOnly]);

  useEffect(() => {
    if (!ready) return;
    void saveOnboarding({ setupDraft: setup, ...(editOnly ? {} : { draftStep: step }) }).catch(() => setError("Your changes could not be saved on this device. Please try again before leaving."));
  }, [setup, step, ready, editOnly]);

  useEffect(() => {
    if (!ready) return;
    setTransitionReady(false);
    entrance.setValue(0);
    const animation = Animated.timing(entrance, { toValue: 1, duration: 220, useNativeDriver: Platform.OS !== "web" });
    animation.start(({ finished }) => { if (finished) setTransitionReady(true); });
    mixpanel.track("Onboarding Screen Viewed", { step_number: step, total_steps_in_flow: 10, flow: "goals_v1", editing: editOnly });
    return () => animation.stop();
  }, [step, ready, entrance, editOnly]);

  const update = (patch: Partial<Setup>) => { setSetup(s => ({ ...s, ...patch })); setSaved(false); };
  const go = (next: number) => { setError(""); setPremiumNeeded(false); setStep(next); };
  const run = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(""); setPremiumNeeded(false);
    try { await fn(); }
    catch (e: unknown) { const err = e as Error & { status?: number }; setError(err.message || "Something went wrong. Please retry."); setPremiumNeeded(err.status === 402); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const back = useCallback(() => {
    if (busyRef.current || lockActivated || step === 1) return;
    setError("");
    if (returnTo) { setStep(returnTo); setReturnTo(null); return; }
    setStep(current => current === 8 ? 11 : current === 11 ? 7 : current === 6 && !selectedGoals(setup).some(g => g !== "trading") ? 4 : current === 5 && !selectedGoals(setup).includes("trading") ? 3 : Math.max(1, current - 1));
  }, [lockActivated, step, returnTo, setup]);
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { if (step === 11) return false; if (step > 1 && !editOnly) { back(); return true; } return false; });
    return () => sub.remove();
  }, [step, editOnly, back]));

  const editStep = (target: number, destination = 7) => { setReturnTo(destination); go(target); };
  const next = () => void run(async () => {
    if (returnTo) { const target = returnTo; setReturnTo(null); go(target); return; }
    if (step === 7) {
      await saveAndApplySetup(setup); setSaved(true);
      if (editOnly) { await onComplete(setup); return; }
      go(11); return;
    }
    if (step === 8 && !accepted) return;
    let nextStep = step + 1;
    const goals = selectedGoals(setup);
    if (nextStep === 4 && !goals.includes("trading")) nextStep = 5;
    if (nextStep === 5 && !goals.some(g => g !== "trading")) nextStep = 6;
    go(Math.min(10, nextStep));
  });
  const later = () => void run(async () => {
    await saveAndApplySetup(setup); setSaved(true); setLockActivated(false); await refresh(); go(10);
  });
  const finish = () => void run(async () => {
    if (!saved && !lockActivated) { await saveAndApplySetup(setup); setSaved(true); }
    await grantExistingTrial(setup).catch(() => {}); // Existing native-only trial, never fabricate a grant.
    await saveOnboarding({ setup, intent: setupIntent(setup), draftStep: 10 });
    await onComplete(setup);
  });
  const activate = () => void run(async () => {
    setConfirmLock(false);
    await activateSetupLock(setup, accepted);
    setLockActivated(true); setSaved(true); await refresh(); go(10);
  });
  const request = (key: PermissionKey) => {
    setError("");
    // Accessibility uses the rich step-by-step guide modal (highlights the
    // exact OEM path: Installed apps → IronLock → Toggle ON) instead of the
    // plain disclosure sheet, because that submenu trips up most users.
    if (key === "accessibility") { setAccGuideOpen(true); return; }
    setPermission(key);
  };
  const requestNextPermission = () => {
    const nextPermission = PERMISSIONS.find(p => ["usage", "accessibility", "overlay", "admin"].includes(p.key) && permissions[p.key] !== "enabled");
    if (nextPermission) request(nextPermission.key); else next();
  };

  if (!ready) return <SafeAreaView style={styles.safe}><ActivityIndicator testID="onboarding-loading" color={C.blue} style={styles.loading} /></SafeAreaView>;
  if (step === 11 && !editOnly) return <PremiumOnboarding setup={setup} onBack={() => go(7)} onDone={() => go(8)} />;
  const ruleProps = { setup, update, edit: setEditor };
  const currentPermission = PERMISSIONS.find(p => p.key === permission);
  const content = step === 1 ? <WelcomeScreen next={next} signIn={() => void run(async () => { await saveOnboarding({ setupDraft: setup, draftStep: 2 }); onSignIn(); })} />
    : step === 2 ? <PrimaryGoal setup={setup} update={update} />
    : step === 3 ? <AdditionalGoals setup={setup} update={update} />
    : step === 4 ? <TradingRules {...ruleProps} />
    : step === 5 ? <FocusRulesScreen {...ruleProps} focus={focus} setFocus={setFocus} />
    : step === 6 ? <ProtectionScreen permissions={permissions} request={request} />
    : step === 7 ? <ReviewScreen setup={setup} edit={editStep} />
    : step === 8 ? <CommitmentScreen accepted={accepted} setAccepted={setAccepted} />
    : step === 9 ? <FirstLockScreen setup={setup} edit={setEditor} editGoals={() => editStep(7, 9)} />
    : <CompleteScreen permissions={permissions} lockActivated={lockActivated} saved={saved} />;
  const label = returnTo ? "Back to review" : step === 6 ? requiredProtectionReady(permissions) ? "Continue" : "Enable protection" : step === 7 ? editOnly ? "Save changes" : "Looks good, continue" : step === 9 ? "Activate Nuclear Lock" : step === 10 ? "Go to Vault" : "Continue";
  const primaryAction = step === 10 ? finish : step === 9 ? () => { if (!accepted) { go(8); setError("Please accept the commitment before activating a lock."); } else setConfirmLock(true); } : step === 6 && !requiredProtectionReady(permissions) ? requestNextPermission : next;
  return <SafeAreaView testID="ironlock-onboarding" style={[styles.safe, step === 1 && styles.dark]} edges={["top", "bottom"]}>
    <StatusBar style={step === 1 ? "light" : "dark"} />
    {step !== 1 && <ProgressHeader step={step === 5 ? 4 : step === 6 ? 5 : step === 7 ? 6 : step} back={lockActivated ? undefined : back} disabled={busy} skip={step === 10 || editOnly ? undefined : step >= 8 ? later : next} />}
    <ScrollView key={step} testID={`onboarding-step-${step}`} contentContainerStyle={step === 1 ? styles.welcomeContent : styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <Animated.View testID={transitionReady ? "onboarding-content-ready" : "onboarding-content-entering"} style={[styles.animated, { opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>{content}</Animated.View>
    </ScrollView>
    {!!error && <View style={styles.errorWrap}><Note testID="onboarding-error" danger>{error}</Note>{premiumNeeded && <TextAction testID="onboarding-open-premium" title="View Premium options" onPress={onPremium} />}</View>}
    {step !== 1 && <View style={styles.bottom}><PrimaryButton testID="onboarding-continue" title={label} onPress={primaryAction} busy={busy} disabled={step === 8 && !accepted} />
      {step === 9 && <TextAction testID="onboarding-maybe-later" title="Maybe later" disabled={busy} onPress={later} />}
      {step === 6 && !requiredProtectionReady(permissions) && <TextAction testID="permissions-do-later" title="Set up later" disabled={busy} onPress={next} />}
    </View>}
    <RulesEditor field={editor} close={() => setEditor(null)} setup={setup} update={update} focus={focus} />
    <Sheet title={currentPermission?.title ?? "Permission"} visible={!!permission} onClose={() => setPermission(null)}>
      <Text testID="permission-disclosure" style={styles.disclosure}>{currentPermission?.disclosure}</Text>
      <PrimaryButton testID="permission-open-settings" title="Open system settings" busy={busy} onPress={() => void run(async () => { const p = permission; setPermission(null); if (p) await requestProtectionPermission(p); await refresh(); })} />
      <TextAction testID="permission-not-now" title="Not now" onPress={() => setPermission(null)} />
    </Sheet>
    <AccessibilityGuideModal
      visible={accGuideOpen}
      onClose={() => setAccGuideOpen(false)}
      onGranted={() => { setAccGuideOpen(false); void refresh(); }}
    />
    <Sheet title="Confirm your Nuclear Lock" visible={confirmLock} onClose={() => setConfirmLock(false)}>
      <Text testID="nuclear-confirmation-summary" style={styles.disclosure}>{`Commit to ${setup.lockMinutes} minutes of blocking? Your selected apps, external browsers, app stores and device Settings will be restricted. Nuclear Lock cannot be paused, shortened or ended early.`}</Text>
      <PrimaryButton testID="onboarding-confirm-lock" title="Confirm and activate" onPress={activate} busy={busy} />
      <TextAction testID="onboarding-cancel-lock" title="Cancel" onPress={() => setConfirmLock(false)} />
    </Sheet>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: C.bg }, dark: { backgroundColor: "#031232" }, loading: { marginTop: 90 }, content: { paddingHorizontal: 22, paddingBottom: 20, flexGrow: 1, width: "100%", maxWidth: 540, alignSelf: "center" }, welcomeContent: { flexGrow: 1, width: "100%", maxWidth: 540, alignSelf: "center" }, animated: { flex: 1 }, bottom: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 12, backgroundColor: C.bg, width: "100%", maxWidth: 540, alignSelf: "center" }, errorWrap: { paddingHorizontal: 22, paddingBottom: 8 }, disclosure: { color: C.text, fontSize: 15, lineHeight: 23, marginBottom: 10 } });