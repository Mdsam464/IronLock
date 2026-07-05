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

export const radii = {
  none: 0,
  sm: 4,
  md: 10,
  lg: 16,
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
