// Central mapping of onboarding screen name → step number (1-indexed).
// Kept in one place so Mixpanel funnels can slice by step_number even if
// screens are renamed later. Derived from actual router.push/replace
// chain in each onboarding screen.
//
// Update this list if the onboarding flow order changes.
export const ONBOARDING_STEPS: Record<string, number> = {
  welcome: 1,
  "guess-hours": 2,
  "guess-pickups": 3,
  "grant-usage": 4,
  "report-1": 5,
  "report-2": 6,
  "life-cost": 7,
  potential: 8,
  "social-proof": 9,
  benefits: 10,
  "focus-goal": 11,
  "pick-blocks": 12,
  permissions: 13,
};

export const ONBOARDING_TOTAL_STEPS = Object.keys(ONBOARDING_STEPS).length;

/**
 * Given a pathname like "_onboarding__welcome" (normalized) or the raw
 * "/(onboarding)/welcome", return the step number, or null if not an
 * onboarding screen.
 */
export function getOnboardingStepNumber(cleanScreenName: string): number | null {
  // cleanScreenName looks like "_onboarding__welcome" after normalization
  // in _layout.tsx (parens stripped, slashes replaced with _).
  const match = cleanScreenName.match(/onboarding[_/]+([a-z0-9-]+)/i);
  if (!match) return null;
  const key = match[1];
  return ONBOARDING_STEPS[key] ?? null;
}

/**
 * Extract the raw onboarding step key (e.g. "welcome") from a normalized
 * pathname. Returns null if not on an onboarding screen.
 */
export function getOnboardingStepKey(cleanScreenName: string): string | null {
  const match = cleanScreenName.match(/onboarding[_/]+([a-z0-9-]+)/i);
  return match ? match[1] : null;
}
