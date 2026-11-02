// Central map of every app route → a stable, human-readable screen name
// used across analytics (Firebase screen_view + Mixpanel screen events).
//
// Why: expo-router's raw pathnames ("/(tabs)/settings", "/broker-circuit")
// are hard to read in dashboards. This resolver turns each route into one
// clean label analysts can recognise at a glance ("Settings", "Broker
// Circuit Breaker"). Onboarding screens reuse their existing display names
// (prefixed "Onboarding: ") so there's a single naming convention.
//
// Keep names SHORT, Title Case, and stable across releases even if the
// on-screen copy changes — funnels key on these.

import { getOnboardingMeta } from "@/src/lib/analytics/onboarding-steps";

// routeKey (last non-group path segment) → friendly analytics name.
const SCREEN_NAMES: Record<string, string> = {
  // Main tabs
  home: "Home",
  index: "Home",
  settings: "Settings",
  stats: "Stats",
  browser: "In-App Browser",

  // Blocking / lock flow
  blocklist: "Blocklist",
  whitelist: "Whitelist",
  "lock-setup": "Lock Setup",
  "lock-active": "Lock Active",
  "lock-preview": "Lock Preview",
  "setup-rules": "Setup Rules",
  "impulse-break": "Impulse Break",

  // Trading (Trader Pro)
  "broker-circuit": "Broker Circuit Breaker",
  "daily-trading-plan": "Daily Trading Plan",
  "smart-trading-lock": "Smart Trading Lock",
  "market-lock": "Market Lock",

  // Premium / purchase
  paywall: "Paywall",
  premium: "Premium Onboarding",
  "my-plan": "My Plan",

  // Post-onboarding / intros
  "all-set": "All Set",
  "onboarding-intro": "Onboarding Intro",
  "welcome-intro": "Welcome Intro",

  // Auth
  "welcome-back": "Sign In",
  "signin-method": "Sign-In Method",
  signup: "Sign Up",
  "create-account": "Create Account",

  // Feedback / ratings
  rate: "Rate App",
  feedback: "Feedback",

  // Ads / diagnostics / admin
  "ad-consent": "Ad Consent",
  "ad-diagnostics": "Ad Diagnostics",
  admin: "Admin",

  // Legal / browsing
  "data-deletion": "Data Deletion",
  "privacy-policy": "Privacy Policy",
  "terms-of-service": "Terms of Service",
  "safe-browser": "Safe Browser",
};

function titleCase(key: string): string {
  return key
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim() || "Home";
}

/**
 * Resolve an expo-router pathname to a stable, human-readable screen name.
 * Onboarding screens return "Onboarding: <Display Name>"; everything else
 * maps via SCREEN_NAMES, falling back to a Title-Cased route key.
 */
export function resolveScreenName(pathname: string): string {
  if (!pathname) return "Home";
  // Normalized form used by the onboarding meta lookup (same shape as the
  // tracker's `clean`): "/(onboarding)/welcome" → "_onboarding_welcome".
  const clean = pathname.replace(/^\/+/, "").replace(/[()/]+/g, "_") || "root";
  const meta = getOnboardingMeta(clean);
  if (meta) return `Onboarding: ${meta.displayName}`;

  // Drop (group) segments like "(tabs)" / "(onboarding)" and take the last
  // real segment as the route key.
  const parts = pathname.split("/").filter((p) => p && !/^\(.*\)$/.test(p));
  const key = parts.length ? parts[parts.length - 1] : "home";
  return SCREEN_NAMES[key] ?? titleCase(key);
}
