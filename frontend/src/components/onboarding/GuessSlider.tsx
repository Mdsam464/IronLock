// Native-driven slider using RN's built-in touch responder (no extra deps).
import { useState, useCallback } from "react";
import { View, StyleSheet, PanResponder, LayoutChangeEvent } from "react-native";
import { colors, radii } from "@/src/lib/theme";

interface Props {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
}

export function GuessSlider({ value, onChange, min, max, step = 1 }: Props) {
  const [width, setWidth] = useState(0);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
  }, []);

  const positionForValue = () => {
    if (max === min) return 0;
    return ((value - min) / (max - min)) * width;
  };

  const handleGesture = (locationX: number) => {
    if (width <= 0) return;
    const clamped = Math.max(0, Math.min(width, locationX));
    const raw = min + (clamped / width) * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, snapped)));
  };

  const responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => handleGesture(e.nativeEvent.locationX),
    onPanResponderMove: (e) => handleGesture(e.nativeEvent.locationX),
  });

  return (
    <View style={styles.wrap} onLayout={onLayout} {...responder.panHandlers}>
      <View style={styles.track} />
      <View
        style={[
          styles.fill,
          { width: Math.max(20, positionForValue()) },
        ]}
      />
      <View
        style={[
          styles.thumb,
          { left: Math.max(0, positionForValue() - 14) },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 40,
    width: "100%",
    justifyContent: "center",
  },
  track: {
    height: 12,
    borderRadius: radii.pill,
    backgroundColor: "rgba(46,124,246,0.15)",
  },
  fill: {
    position: "absolute",
    left: 0,
    height: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.brand,
  },
  thumb: {
    position: "absolute",
    top: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.brand,
    borderWidth: 4,
    borderColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 3,
  },
});
