// IronLock design tokens — LIGHT MODE (post-onboarding-redesign 2026-06)
// Same key names as before so the existing dark-mode screens auto-swap.
export const colors = {
  // ---- Surfaces ----
  bg: "#FFFFFF",
  surface: "#F5F7FA",
  surfaceElevated: "#EEF2F7",
  border: "rgba(15,23,42,0.08)",
  borderActive: "rgba(46,124,246,0.5)",
  borderSubtle: "rgba(15,23,42,0.14)",

  // ---- Brand: Stay-Focused-style bright blue ----
  brand: "#2E7CF6",
  brandDim: "rgba(46,124,246,0.10)",
  brandSoft: "rgba(46,124,246,0.04)",

  // ---- Text ----
  textPrimary: "#0F172A",
  textSecondary: "#475569",
  textTertiary: "#94A3B8",

  // ---- Semantic ----
  nuclear: "#EF4444",
  nuclearDim: "rgba(239,68,68,0.10)",
  safe: "#22C55E",
  safeDim: "rgba(34,197,94,0.12)",
  warn: "#F59E0B",
  gold: "#D4A017",
};

// Rounded corners are used everywhere for buttons & cards. Bumping the
// small/medium tokens rounds off every CTA in the app in one go instead
// of hunting down 55+ StyleSheet definitions individually. See the
// "round all buttons" pass (2026-06) for context.
export const radii = {
  none: 0,
  sm: 12,   // was 4 — used for buttons, chips, and small cards
  md: 16,   // was 10 — used for medium cards and larger buttons
  lg: 20,   // was 16 — used for hero cards and modal sheets
  pill: 999,
};

export const space = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const typography = {
  mono: "monospace" as const,
  hero: { fontSize: 40, fontWeight: "800" as const, letterSpacing: -1 },
  h1: { fontSize: 30, fontWeight: "800" as const, letterSpacing: -0.5 },
  h2: { fontSize: 22, fontWeight: "700" as const, letterSpacing: -0.3 },
  body: { fontSize: 15, fontWeight: "400" as const, lineHeight: 22 },
  bodyBold: { fontSize: 15, fontWeight: "600" as const },
  label: {
    fontSize: 11,
    fontWeight: "700" as const,
    letterSpacing: 1.5,
    textTransform: "uppercase" as const,
  },
  caption: { fontSize: 12, fontWeight: "500" as const, color: "#94A3B8" },
  timer: {
    fontFamily: "monospace" as const,
    fontSize: 64,
    fontWeight: "800" as const,
    letterSpacing: -2,
  },
};
