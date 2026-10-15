import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { Image, StyleSheet, View } from "react-native";
import { C } from "./ui";

export function LockEmblem({ size = 210, simple = false }: { size?: number; simple?: boolean }) {
  return <Svg width={size} height={size} viewBox="0 0 220 230">
    <Defs><LinearGradient id="onboard-shield" x1="0" y1="0" x2="0.85" y2="1"><Stop offset="0" stopColor="#42D9FF" /><Stop offset="0.45" stopColor="#087EF7" /><Stop offset="1" stopColor="#1635BC" /></LinearGradient><LinearGradient id="onboard-ring"><Stop offset="0" stopColor="#086FFF" /><Stop offset="0.5" stopColor="#19D2FA" /><Stop offset="1" stopColor="#1AD5A3" /></LinearGradient></Defs>
    {!simple && <Ellipse cx="110" cy="145" rx="103" ry="36" transform="rotate(-20 110 145)" stroke="url(#onboard-ring)" strokeWidth="12" fill="none" />}
    <Path d="M72 78V59a38 38 0 0 1 76 0v19" stroke="url(#onboard-shield)" strokeWidth="14" fill="none" />
    <Path d="M50 84Q77 64 110 69Q143 64 170 84v55q0 54-60 77-60-23-60-77Z" fill="url(#onboard-shield)" />
    <Circle cx="110" cy="102" r="12" fill={C.white} />
    <Path d="M84 137q4-21 26-21t26 21q-14-3-26 16-12-19-26-16ZM60 149q27-5 50 26 23-31 50-26-12 31-50 28-38 3-50-28Z" fill={C.white} />
    {!simple && <Path d="M12 169q-6 29 49 27 67-3 130-51" stroke="url(#onboard-ring)" strokeWidth="11" strokeLinecap="round" fill="none" />}
  </Svg>;
}
export function WelcomeArt() {
  return <View style={styles.hero} testID="welcome-illustration">
    <Image testID="welcome-reference-art" accessibilityLabel="IronLock shield with glowing blue coil, three cubes, and glossy Instagram, Robinhood, Facebook and Zerodha icons" source={require("@/src/assets/welcome-reference-art.png")} style={styles.referenceArt} resizeMode="contain" />
  </View>;
}
export function WelcomeBackdrop() {
  return <View testID="welcome-glossy-background" style={styles.backdrop}>
    <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="welcome-depth" x1="0" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor="#031435" /><Stop offset="0.36" stopColor="#030D2D" /><Stop offset="0.65" stopColor="#031232" /><Stop offset="1" stopColor="#020B24" />
        </LinearGradient>
        <RadialGradient id="welcome-top-sheen" cx="195" cy="58" rx="240" ry="135" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#0B4AA6" stopOpacity={0.06} /><Stop offset="1" stopColor="#0B4AA6" stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="welcome-low-sheen" cx="34" cy="600" rx="240" ry="290" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#0856AD" stopOpacity={0.1} /><Stop offset="1" stopColor="#0856AD" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="390" height="844" fill="url(#welcome-depth)" />
      <Rect width="390" height="844" fill="url(#welcome-top-sheen)" />
      <Rect width="390" height="844" fill="url(#welcome-low-sheen)" />
    </Svg>
  </View>;
}
export function Confetti() {
  const pieces = [[16, 50], [57, 83], [26, 140], [73, 20], [230, 20], [280, 65], [244, 110], [277, 163], [48, 186], [211, 190]];
  const colors = [C.blue, "#FFC842", "#23AFED", C.orange, C.red, C.purple];
  return <Svg width="100%" height={220} viewBox="0 0 300 220" style={StyleSheet.absoluteFill} pointerEvents="none">{pieces.map(([x, y], i) => <G key={i} transform={`rotate(${i % 2 ? 35 : -35} ${x} ${y})`}><Rect x={x} y={y} width={5} height={10} rx={1} fill={colors[i % colors.length]} /></G>)}</Svg>;
}
const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, pointerEvents: "none" },
  // Original approved scene; only screenshot chrome/Skip text and edge seams removed.
  referenceArt: { width: "100%", height: "100%" },
  hero: { alignItems: "center", justifyContent: "center", height: 286, width: "100%", maxWidth: 350, alignSelf: "center" },
});