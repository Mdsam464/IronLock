// Two-row before/after horizontal bars. Used on the "potential" screen.
import { View, Text, StyleSheet } from "react-native";
import { colors, radii, space } from "@/src/lib/theme";

interface Props {
  title: string;
  youLabel: string;
  youValue: string;
  youPercent: number; // 0..1 fill of the bar
  focusedLabel: string;
  focusedValue: string;
  focusedPercent: number;
}

export function ComparisonBar({
  title,
  youLabel,
  youValue,
  youPercent,
  focusedLabel,
  focusedValue,
  focusedPercent,
}: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.row}>
        <Text style={styles.rowLabel}>{youLabel}</Text>
        <Text style={styles.rowValue}>{youValue}</Text>
      </View>
      <View style={styles.trackDark}>
        <View style={[styles.fillRed, { width: `${Math.min(100, Math.max(4, youPercent * 100))}%` }]} />
      </View>
      <View style={[styles.row, { marginTop: space.md }]}>
        <Text style={styles.rowLabel}>{focusedLabel}</Text>
        <Text style={styles.rowValue}>{focusedValue}</Text>
      </View>
      <View style={styles.trackDark}>
        <View style={[styles.fillGreen, { width: `${Math.min(100, Math.max(4, focusedPercent * 100))}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", marginBottom: space.xl },
  title: {
    textAlign: "center",
    fontSize: 20,
    fontWeight: "700",
    color: colors.textPrimary,
    marginBottom: space.md,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  rowLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: "500" },
  rowValue: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  trackDark: {
    height: 14,
    borderRadius: radii.pill,
    backgroundColor: "#0F172A",
    overflow: "hidden",
  },
  fillRed: {
    height: "100%",
    borderRadius: radii.pill,
    backgroundColor: "#F87171",
  },
  fillGreen: {
    height: "100%",
    borderRadius: radii.pill,
    backgroundColor: colors.safe,
  },
});
