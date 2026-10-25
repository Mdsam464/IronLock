import { api, type LockStatus } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { loadOnboarding, saveOnboarding } from "@/src/lib/onboarding-store";
import { saveCustomHours, saveRegion } from "@/src/lib/market-hours";
import { selectedGoals, setupIntent, TRADING_APPS, type Setup, type Goal } from "@/src/lib/setup-model";
import { readProtectionPermissions, requiredProtectionReady } from "@/src/lib/setup-permissions";

export type BlockPlan = { categories: string[]; packages: string[]; domains: string[] };
const extraDomains = {
  social_media: ["instagram.com", "facebook.com", "youtube.com", "tiktok.com", "reddit.com", "x.com"],
  entertainment: ["netflix.com", "primevideo.com", "disneyplus.com", "hotstar.com", "twitch.tv", "youtube.com"],
  news: ["bbc.com", "bbc.co.uk", "cnn.com", "reuters.com", "nytimes.com", "theguardian.com", "news.google.com", "timesofindia.indiatimes.com"],
  adult: [] as string[],
};

export async function buildBlockPlan(setup: Setup, goals: Goal[] = selectedGoals(setup)): Promise<BlockPlan> {
  const preset = await api.presetBlocklist();
  const packages = new Set<string>();
  const domains = new Set<string>();
  const categories = new Set<string>();
  if (goals.includes("trading")) {
    setup.tradingApps.forEach(p => packages.add(p));
    TRADING_APPS.filter(a => setup.tradingApps.includes(a.id)).forEach(a => a.domains.forEach(d => domains.add(d)));
  }
  for (const goal of goals) {
    if (goal === "trading") continue;
    const rule = setup.focusRules[goal];
    rule.blockedApps.forEach(p => packages.add(p));
    for (const cat of rule.blockedWebsites) {
      extraDomains[cat].forEach(d => domains.add(d));
      if (cat === "adult") {
        categories.add("adult");
        (preset.adult ?? []).forEach(p => { if (p.domain) domains.add(p.domain); });
      }
    }
  }
  // The intersection is the existing browser/store lockdown, not all broker/social apps.
  // This preserves exact app choices rather than silently blocking whole categories.
  if (packages.size || domains.size) {
    const common = new Set((preset.gambling ?? []).flatMap(p => p.package ? [p.package] : []));
    (preset.adult ?? []).forEach(p => { if (p.package && common.has(p.package)) packages.add(p.package); });
  }
  return { categories: [...categories], packages: [...packages], domains: [...domains] };
}

export async function saveAndApplySetup(setup: Setup) {
  const id = await getOrCreateDeviceId();
  await api.registerDevice(id);
  const plan = await buildBlockPlan(setup);
  await api.saveOnboardingSetup(id, setup);
  await api.setBlocklist(id, plan.categories, plan.packages);
  if (selectedGoals(setup).includes("trading")) {
    await saveCustomHours({ ...setup.tradingHours, label: "My trading hours" });
    await saveRegion("custom");
  }
  await saveOnboarding({ setup, setupDraft: setup, intent: setupIntent(setup), blockedPackages: plan.packages });
  return plan;
}

export async function grantExistingTrial(setup: Setup) {
  if (!NATIVE_AVAILABLE) return;
  // New onboarding explicitly offers the trial before commitment. Never grant
  // a different trial automatically after the user chose to continue free.
  if ((await loadOnboarding()).premiumChoice) return;
  const id = await getOrCreateDeviceId();
  const fingerprint = await native.getInstallFingerprint();
  if (fingerprint) await api.trialStart(id, setupIntent(setup), fingerprint);
}

export async function restoreNativeLock(status: Extract<LockStatus, { active: true }>) {
  if (!NATIVE_AVAILABLE) throw new Error("App blocking requires the IronLock Android app. No lock has been activated here.");
  const endsAt = Date.now() + status.remaining_seconds * 1000;
  const preset = await api.presetBlocklist();
  const packages = new Set(status.custom_block_packages);
  status.categories.forEach(c => (preset[c] ?? []).forEach(p => { if (p.package) packages.add(p.package); }));
  await native.setBlockedPackages([...packages]);
  await native.setWhitelistPackages(status.whitelist_packages);
  // Translate the server's remaining duration to the native clock, not the selected duration.
  await native.setLockActive(true, endsAt);
}

export async function activateSetupLock(setup: Setup, accepted: boolean, goals?: Goal[], minutes: number = setup.lockMinutes): Promise<Extract<LockStatus, { active: true }>> {
  if (!accepted) throw new Error("Please accept the commitment before starting a lock.");
  if (!NATIVE_AVAILABLE) throw new Error("Real app blocking is available in the IronLock Android app only. You can save your setup and choose Maybe later.");
  const grants = await readProtectionPermissions();
  if (!requiredProtectionReady(grants)) throw new Error("Enable Usage access, Accessibility, Display over other apps and Device administrator before activating a lock.");
  const id = await getOrCreateDeviceId();
  await api.registerDevice(id);
  let status = await api.lockStatus(id);
  if (!status.active) {
    const plan = await saveAndApplySetup(setup);
    const scoped = goals ? await buildBlockPlan(setup, goals) : plan;
    if (!scoped.packages.length && !scoped.domains.length) throw new Error("Select at least one app or website category before activating.");
    await grantExistingTrial(setup);
    const ent = await api.lockEntitlements(id);
    if (ent.enforce_soft_lock && ent.max_lock_seconds !== null && minutes * 60 > ent.max_lock_seconds) {
      const err = new Error("This duration exceeds your current allowance. Choose a shorter duration or open Premium.") as Error & { status: number };
      err.status = 402; throw err;
    }
    const whitelist = await api.getWhitelist(id);
    try {
      await api.lockStart({ device_id: id, duration_seconds: minutes * 60, categories: scoped.categories,
        custom_block_packages: scoped.packages, custom_block_domains: scoped.domains,
        whitelist_packages: whitelist.packages, confirmation: "I AGREE" });
    } catch (error) {
      // A dropped response can still mean a server-side success. Reconcile before retrying.
      const reconciled = await api.lockStatus(id).catch(() => null);
      if (!reconciled?.active) throw error;
    }
    status = await api.lockStatus(id);
  }
  if (!status.active) throw new Error("The server did not confirm an active lock. Please retry.");
  await restoreNativeLock(status);
  await saveOnboarding({ firstLockSessionId: status.session_id });
  const focus = goals?.length === 1 ? goals[0] : undefined;
  if (focus && focus !== "trading") {
    await saveOnboarding({ focusSession: { goal: focus, endsAt: Date.now() + status.remaining_seconds * 1000, breakMinutes: setup.focusRules[focus].breakMinutes } });
  }
  return status;
}