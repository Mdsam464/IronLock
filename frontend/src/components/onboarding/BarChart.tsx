// Small vertical bar chart with a dashed average line.
import { View, Text, StyleSheet } from "react-native";
import { colors, radii } from "@/src/lib/theme";

interface Props {
  values: number[]; // 7 entries
  labels: string[]; // 7 entries
  average: number;
  maxOverride?: number;
}

export function BarChart({ values, labels, average, maxOverride }: Props) {
  const max = maxOverride ?? Math.max(...values, average, 1) * 1.15;
  const chartH = 140;

  return (
    <View style={styles.chartWrap}>
      <View style={{ position: "relative", height: chartH, flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
        {values.map((v, i) => {
          const h = Math.max(4, (v / max) * chartH);
          return (
            <View key={i} style={{ flex: 1, alignItems: "center" }}>
              <View
                style={{
                  width: "70%",
                  height: h,
                  borderRadius: radii.sm,
                  backgroundColor: colors.brand,
                }}
              />
            </View>
          );
        })}
        {/* Dashed average line */}
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: chartH - (average / max) * chartH,
            height: 1,
            borderTopWidth: 1,
            borderColor: colors.textTertiary,
            borderStyle: "dashed",
          }}
        />
      </View>
      <View style={styles.axis}>
        {labels.map((l, i) => (
          <Text key={i} style={styles.axisLabel}>{l}</Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chartWrap: { width: "100%", marginTop: 12 },
  axis: { flexDirection: "row", marginTop: 8 },
  axisLabel: {
    flex: 1,
    textAlign: "center",
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: "600",
  },
});
