// Central mapping of onboarding screen name → step number, display name,
// and flow. Kept in one place so Mixpanel funnels can slice by any of
// these dimensions even if screens are renamed later.
//
// **Naming convention**:
//   * `key`          — matches the file name in app/(onboarding)/*.tsx
//   * `stepNumber`   — sequential order within the user's chosen flow
//                       (1-indexed). Some steps live in multiple flows,
//                       so stepNumber is scoped by flow.
//   * `displayName`  — human-readable label used as the Mixpanel event
//                       name (e.g. "Onboarding: Guess Weekly Hours").
//                       Analytics team reads this in the Events tab.
//   * `flow`         — which intent path visits this screen. "shared"
//                       means every user sees it (like `intent` itself).
//
// If the flow order changes, update this file — everything else
// downstream (analytics, funnels) picks up the change automatically.

export type OnboardingFlow = "shared" | "trading" | "productivity";

export interface OnboardingStepMeta {
  key: string;             // file name in app/(onboarding)/*.tsx
  stepNumber: number;      // 1-indexed within its flow
  displayName: string;     // Mixpanel event / dashboard label
  flow: OnboardingFlow;
  totalStepsInFlow: number;
}

// Ordered list — order here defines stepNumber implicitly per flow.
// This is the SINGLE source of truth for onboarding analytics naming.
const _SHARED: Omit<OnboardingStepMeta, "stepNumber" | "totalStepsInFlow">[] = [
  { key: "intent",       displayName: "Intent Picker",         flow: "shared" },
];

const _TRADING: Omit<OnboardingStepMeta, "stepNumber" | "totalStepsInFlow">[] = [
  { key: "trader-1",     displayName: "Trader: FOMO Warning",  flow: "trading" },
  { key: "trader-2",     displayName: "Trader: Loss Stats",    flow: "trading" },
  { key: "trader-3",     displayName: "Trader: ESMA Regulator Notice", flow: "trading" },
];

const _PRODUCTIVITY: Omit<OnboardingStepMeta, "stepNumber" | "totalStepsInFlow">[] = [
  { key: "welcome",      displayName: "Welcome",               flow: "productivity" },
  { key: "guess-hours",  displayName: "Guess Weekly Hours",    flow: "productivity" },
  { key: "guess-pickups",displayName: "Guess Daily Pickups",   flow: "productivity" },
  { key: "grant-usage",  displayName: "Grant Usage Access",    flow: "productivity" },
  { key: "report-1",     displayName: "Report: Weekly Truth",  flow: "productivity" },
  { key: "report-2",     displayName: "Report: Life Impact",   flow: "productivity" },
  { key: "life-cost",    displayName: "Life Cost Calculator",  flow: "productivity" },
  { key: "potential",    displayName: "Your Potential",        flow: "productivity" },
  { key: "social-proof", displayName: "Social Proof",          flow: "productivity" },
  { key: "benefits",     displayName: "Benefits Recap",        flow: "productivity" },
  { key: "focus-goal",   displayName: "Focus Goal Setter",     flow: "productivity" },
  { key: "pick-blocks",  displayName: "Pick Blocklist",        flow: "productivity" },
  { key: "permissions",  displayName: "Grant Permissions",     flow: "productivity" },
];

function buildFlow(list: Omit<OnboardingStepMeta, "stepNumber" | "totalStepsInFlow">[]): OnboardingStepMeta[] {
  const total = list.length;
  return list.map((s, i) => ({ ...s, stepNumber: i + 1, totalStepsInFlow: total }));
}

const SHARED = buildFlow(_SHARED);
const TRADING = buildFlow(_TRADING);
const PRODUCTIVITY = buildFlow(_PRODUCTIVITY);

/** Flat lookup: screen key → meta. Prefer the productivity variant
 * for shared-key screens (there are none today, but this keeps the
 * lookup deterministic if that ever changes). */
export const ONBOARDING_META: Record<string, OnboardingStepMeta> = Object.fromEntries(
  [...SHARED, ...TRADING, ...PRODUCTIVITY].map((m) => [m.key, m]),
);

/** Legacy shim — kept so existing callers in `_layout.tsx` continue to
 * work without a rewrite. Returns the stepNumber of the given key
 * within ITS flow (not a global index). */
export const ONBOARDING_STEPS: Record<string, number> = Object.fromEntries(
  Object.values(ONBOARDING_META).map((m) => [m.key, m.stepNumber]),
);

/** Legacy shim — represents the LARGEST flow's length. Kept for
 * backwards-compat with the previous single-flow assumption. */
export const ONBOARDING_TOTAL_STEPS = Math.max(
  ...Object.values(ONBOARDING_META).map((m) => m.totalStepsInFlow),
);

/** Given a normalized pathname (e.g. `_onboarding__welcome`), return
 * the step number within its flow, or null if not an onboarding screen. */
export function getOnboardingStepNumber(cleanScreenName: string): number | null {
  const key = getOnboardingStepKey(cleanScreenName);
  if (!key) return null;
  return ONBOARDING_META[key]?.stepNumber ?? null;
}

/** Extract the raw onboarding step key (e.g. "welcome") from a
 * normalized pathname. Returns null if not on an onboarding screen. */
export function getOnboardingStepKey(cleanScreenName: string): string | null {
  const match = cleanScreenName.match(/onboarding[_/]+([a-z0-9-]+)/i);
  return match ? match[1] : null;
}

/** Full meta lookup — the display-name + flow are what powers per-screen
 * Mixpanel events. Prefer this over the two functions above whenever
 * caller code needs the analytics-friendly name. */
export function getOnboardingMeta(cleanScreenName: string): OnboardingStepMeta | null {
  const key = getOnboardingStepKey(cleanScreenName);
  if (!key) return null;
  return ONBOARDING_META[key] ?? null;
}
