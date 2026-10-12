import { useId, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, Ellipse, LinearGradient, Path, Rect, Stop } from "react-native-svg";

// Keep the supplied Settings palette; raster antialiasing is not a design token.
const palette = {
  white: "#FFFFFF", blue: "#287AF5", navy: "#15223D",
  secondary: "#7E8DA7", border: "#E6ECF5", orange: "#FF9F1C",
  bug: "#17285D", barsTop: "#4271FD", barsBottom: "#3464FB",
  starLight: "#22AAFF", bulbLight: "#FFBC36", shadow: "#C8DDF5",
};

type DetailIcon = "bug" | "analytics" | "star" | "bulb" | "mail";

function BugGlyph() {
  return (
    <Svg width={29} height={29} viewBox="0 0 28 28" fill="none">
      <Path d="M10.5 6 8 3.8M17.5 6 20 3.8M7.4 10.5 4 8.2M6.8 15H3.5M7.6 20 4.5 23M20.6 10.5 24 8.2M21.2 15h3.3M20.4 20l3.1 3" stroke={palette.bug} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M9.5 8.2V7a4.5 4.5 0 0 1 9 0v1.2" stroke={palette.bug} strokeWidth={2.2} />
      <Ellipse cx={14} cy={16} rx={6.4} ry={9} stroke={palette.bug} strokeWidth={2.3} />
      <Path d="M14 8v16" stroke={palette.bug} strokeWidth={2.1} strokeLinecap="round" />
    </Svg>
  );
}

function AnalyticsGlyph() {
  const gradient = `detail-bars-${useId().replace(/:/g, "")}`;
  return (
    <Svg width={31} height={32} viewBox="0 0 30 32">
      <Defs><LinearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor={palette.barsTop} />
        <Stop offset="1" stopColor={palette.barsBottom} />
      </LinearGradient></Defs>
      <Rect x={1} y={18} width={7.2} height={13} rx={3} fill={`url(#${gradient})`} />
      <Rect x={11.4} y={10} width={7.2} height={21} rx={3} fill={`url(#${gradient})`} />
      <Rect x={21.8} y={1} width={7.2} height={30} rx={3} fill={`url(#${gradient})`} />
    </Svg>
  );
}

function StarGlyph() {
  return (
    <Svg width={29} height={29} viewBox="0 0 28 28">
      <Path d="m14 1.8 3.65 8.05 8.75.85-6.6 5.85 1.9 8.6L14 20.6l-7.7 4.55 1.9-8.6-6.6-5.85 8.75-.85Z" fill={palette.blue} />
      <Path d="m14 1.8 3.65 8.05 8.75.85L14 14Z" fill={palette.starLight} />
    </Svg>
  );
}

function BulbGlyph() {
  return (
    <Svg width={29} height={31} viewBox="0 0 28 32">
      <Path d="M14 1.5a9.4 9.4 0 0 0-9.4 9.4c0 3.5 1.8 5.7 4 7.9 1.2 1.2 1.7 2.2 1.7 4h7.4c0-1.8.5-2.8 1.7-4 2.2-2.2 4-4.4 4-7.9A9.4 9.4 0 0 0 14 1.5Z" fill={palette.orange} />
      <Path d="M7.5 10.2a6.5 6.5 0 0 1 6.2-6" fill="none" stroke={palette.bulbLight} strokeWidth={1.7} strokeLinecap="round" />
      <Path d="M12.3 23v-8.2l-3.1-3.2 2.4-1.2L14 13l2.4-2.6 2.4 1.2-3.1 3.2V23" fill="none" stroke={palette.white} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
      <Rect x={10.3} y={24.3} width={7.4} height={2.3} rx={1.1} fill={palette.orange} />
      <Path d="M11.1 28.2h5.8c-.3 1.7-1.3 2.3-2.9 2.3s-2.6-.6-2.9-2.3Z" fill={palette.orange} />
    </Svg>
  );
}

function MailGlyph() {
  return (
    <Svg width={29} height={29} viewBox="0 0 28 28" fill="none">
      <Rect x={2.2} y={5.5} width={23.6} height={17.5} rx={1.5} stroke={palette.blue} strokeWidth={2.1} />
      <Path d="m3.2 7 10.1 8a1.2 1.2 0 0 0 1.4 0l10.1-8" stroke={palette.blue} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const glyphs = { bug: BugGlyph, analytics: AnalyticsGlyph, star: StarGlyph, bulb: BulbGlyph, mail: MailGlyph };

export function SettingsDetailSection({ title, testID, children }: {
  title: string; testID: string; children: ReactNode;
}) {
  return (
    <View testID={testID} style={styles.section}>
      <Text testID={`${testID}-heading`} style={styles.heading}>{title}</Text>
      <View style={styles.shadow}>
        <View testID={`${testID}-card`} style={styles.card}>{children}</View>
      </View>
    </View>
  );
}

export function SettingsDetailRow({ icon, title, subtitle, onPress, testID, busy = false, debug = false }: {
  icon: DetailIcon; title: string; subtitle?: string; onPress: () => void;
  testID: string; busy?: boolean; debug?: boolean;
}) {
  const Icon = glyphs[icon];
  return (
    <Pressable testID={testID} onPress={onPress} disabled={busy}
      accessibilityRole="button" accessibilityLabel={title} accessibilityHint={subtitle}
      accessibilityState={{ disabled: busy, busy }}
      style={({ pressed }) => [styles.row, debug && styles.debugRow, pressed && styles.pressed]}>
      <View testID={`${testID}-icon`} style={styles.icon}><Icon /></View>
      <View style={styles.copy}>
        <Text testID={`${testID}-title`} style={styles.title}>{title}</Text>
        {subtitle ? <Text testID={`${testID}-subtitle`} style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {busy ? <ActivityIndicator testID={`${testID}-loading`} size="small" color={palette.blue} /> : (
        <Svg testID={`${testID}-chevron`} width={12} height={18} viewBox="0 0 12 18" fill="none">
          <Path d="m3.5 3.5 4.2 5.5-4.2 5.5" stroke={palette.navy} strokeOpacity={0.78} strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      )}
    </Pressable>
  );
}

export function SettingsDetailDivider() {
  return <View style={styles.divider} />;
}

export function SettingsDetailFooter() {
  return <Text testID="settings-footer" style={styles.footer}>IronLock · v1.0 · Stay the course.</Text>;
}

const styles = StyleSheet.create({
  section: { marginTop: 16 },
  heading: { color: palette.navy, fontSize: 13, lineHeight: 18, fontWeight: "700", letterSpacing: 1.5, marginBottom: 8 },
  shadow: { borderRadius: 19, shadowColor: palette.shadow, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.16, shadowRadius: 12, elevation: 1 },
  card: { backgroundColor: palette.white, borderRadius: 19, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", minHeight: 44, paddingHorizontal: 13, paddingVertical: 6, gap: 12 },
  debugRow: { minHeight: 62, paddingVertical: 10 },
  pressed: { opacity: 0.6 },
  icon: { width: 32, minHeight: 32, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0 },
  title: { color: palette.navy, fontSize: 15, fontWeight: "400", lineHeight: 20 },
  subtitle: { color: palette.secondary, fontSize: 12.5, lineHeight: 17, fontWeight: "400" },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: palette.border, marginLeft: 57, marginRight: 13 },
  footer: { textAlign: "center", color: palette.secondary, fontSize: 12, lineHeight: 18, marginTop: 12, marginBottom: 8 },
});