import { useEffect, useId, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, Image as SvgImage, Path, RadialGradient, Stop } from "react-native-svg";
import { LOCK_RING, remainingRingGeometry, remainingRingRatio } from "@/src/lib/lock-ring";

function useDisplayedRatio(ratio: number) {
  const value = useRef(new Animated.Value(ratio)).current;
  const [displayed, setDisplayed] = useState(ratio);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => { if (alive) setReducedMotion(enabled); }).catch(() => {});
    const event = AccessibilityInfo.addEventListener("reduceMotionChanged", setReducedMotion);
    const listener = value.addListener(({ value: next }) => setDisplayed(next));
    return () => { alive = false; event.remove(); value.removeListener(listener); };
  }, [value]);
  useEffect(() => {
    if (reducedMotion || ratio === 0 || ratio === 1) { value.stopAnimation(); value.setValue(ratio); setDisplayed(ratio); return; }
    const animation = Animated.timing(value, { toValue: ratio, duration: 450, easing: Easing.out(Easing.quad), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [ratio, reducedMotion, value]);
  return displayed;
}

export function ActiveLockRing({ remaining, duration }: { remaining: number; duration: number }) {
  const ratio = remainingRingRatio(remaining, duration);
  const displayed = useDisplayedRatio(ratio);
  const geometry = remainingRingGeometry(displayed);
  const id = `lock-ring-${useId().replace(/:/g, "")}`;
  const texture = { x: LOCK_RING.x, y: LOCK_RING.y, width: LOCK_RING.size, height: LOCK_RING.size };
  return <View testID="active-lock-time-ring" accessible accessibilityRole="progressbar" accessibilityLabel="Lock time remaining" accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100), text: `${Math.round(ratio * 100)}% time remaining` }} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} aria-valuetext={`${Math.round(ratio * 100)}% time remaining`} style={styles.layer}>
    <Svg width="100%" height="100%" viewBox="0 0 852 1675">
      <Defs>
        <ClipPath id={`${id}-remaining`}><Path testID="active-lock-ring-sector" d={geometry.sector} /></ClipPath>
        <RadialGradient id={`${id}-head`} cx="30%" cy="25%" r="85%">
          <Stop offset="0" stopColor="#FFFFFF" /><Stop offset="0.5" stopColor="#E2FCFF" /><Stop offset="0.85" stopColor="#79DFFF" /><Stop offset="1" stopColor="#278EE5" />
        </RadialGradient>
      </Defs>
      <SvgImage testID="active-lock-ring-elapsed" {...texture} href={require("@/src/assets/active-lock-ring-elapsed.png")} />
      {geometry.remaining > 0 && <SvgImage testID="active-lock-ring-remaining" {...texture} href={require("@/src/assets/active-lock-ring-remaining.png")} clipPath={geometry.remaining < 1 ? `url(#${id}-remaining)` : undefined} />}
      {geometry.remaining > 0 && <>
        <Circle cx={geometry.headX} cy={geometry.headY} r={29} fill="#37C9FF" opacity={0.2} />
        <Circle testID="active-lock-ring-highlight" cx={geometry.headX} cy={geometry.headY} r={20} fill={`url(#${id}-head)`} stroke="#CEFAFF" strokeWidth={2} />
      </>}
    </Svg>
  </View>;
}

const styles = StyleSheet.create({ layer: { ...StyleSheet.absoluteFillObject, pointerEvents: "none" } });