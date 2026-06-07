// IronLock design tokens — derived from /app/design_guidelines.json
export const colors = {
  bg: "#050505",
  surface: "#111111",
  surfaceElevated: "#1A1A1A",
  border: "rgba(255,255,255,0.06)",
  borderActive: "rgba(0,180,255,0.45)",
  borderSubtle: "rgba(255,255,255,0.12)",

  brand: "#00B4FF",
  brandDim: "rgba(0,180,255,0.15)",
  brandSoft: "rgba(0,180,255,0.08)",

  textPrimary: "#FFFFFF",
  textSecondary: "#A3A3A3",
  textTertiary: "#525252",

  nuclear: "#FF3333",
  nuclearDim: "rgba(255,51,51,0.15)",
  safe: "#4ADE80",
  safeDim: "rgba(74,222,128,0.15)",
};

export const radii = {
  none: 0,
  sm: 4,
  md: 8,
  lg: 12,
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
  // Font families: we use system mono for countdown so no extra font loading needed.
  mono: "monospace" as const,
  hero: { fontSize: 40, fontWeight: "800" as const, letterSpacing: -1 },
  h1: { fontSize: 28, fontWeight: "700" as const, letterSpacing: -0.5 },
  h2: { fontSize: 22, fontWeight: "700" as const, letterSpacing: -0.3 },
  body: { fontSize: 15, fontWeight: "400" as const, lineHeight: 22 },
  bodyBold: { fontSize: 15, fontWeight: "600" as const },
  label: {
    fontSize: 11,
    fontWeight: "600" as const,
    letterSpacing: 2,
    textTransform: "uppercase" as const,
  },
  caption: { fontSize: 12, fontWeight: "500" as const, color: "#A3A3A3" },
  timer: {
    fontFamily: "monospace" as const,
    fontSize: 64,
    fontWeight: "800" as const,
    letterSpacing: -2,
  },
};
