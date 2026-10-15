import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Image, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient as Gradient } from "expo-linear-gradient";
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
    <View style={styles.glow} />
    <View style={styles.suppliedIconFrame}>
      <Image testID="welcome-supplied-icon" accessibilityLabel="IronLock logo" source={require("@/src/assets/ironlock-logo.png")} style={styles.suppliedIcon} resizeMode="contain" />
    </View>
    <Gradient colors={["#7133D8", "#E13482", "#FFC466"]} style={[styles.app, styles.instagram]}><Ionicons name="logo-instagram" color={C.white} size={36} /></Gradient>
    <Gradient colors={["#35ACFF", "#1153E0"]} style={[styles.app, styles.facebook]}><Ionicons name="logo-facebook" color={C.white} size={40} /></Gradient>
    <View style={[styles.app, styles.leaf]}><Ionicons name="leaf" color="#25DF91" size={34} /></View>
    <View style={[styles.app, styles.broker]}><Ionicons name="trending-up" color={C.blue} size={36} /></View>
  </View>;
}
export function Confetti() {
  const pieces = [[16, 50], [57, 83], [26, 140], [73, 20], [230, 20], [280, 65], [244, 110], [277, 163], [48, 186], [211, 190]];
  const colors = [C.blue, "#FFC842", "#23AFED", C.orange, C.red, C.purple];
  return <Svg width="100%" height={220} viewBox="0 0 300 220" style={StyleSheet.absoluteFill} pointerEvents="none">{pieces.map(([x, y], i) => <G key={i} transform={`rotate(${i % 2 ? 35 : -35} ${x} ${y})`}><Rect x={x} y={y} width={5} height={10} rx={1} fill={colors[i % colors.length]} /></G>)}</Svg>;
}
const styles = StyleSheet.create({
  // The bundled PNG is byte-identical to the user's managed-storage attachment.
  // Trim only its white outer margin; do not redraw, recolor or stretch the icon.
  suppliedIconFrame: { width: 210, height: 210, borderRadius: 46, overflow: "hidden" },
  suppliedIcon: { position: "absolute", width: 242, height: 242, left: -16, top: -16 },
  hero: { alignItems: "center", justifyContent: "center", height: 286, width: "100%", maxWidth: 350, alignSelf: "center" }, glow: { position: "absolute", width: 244, height: 244, borderRadius: 122, backgroundColor: "#073A8B", opacity: 0.45 }, app: { width: 56, height: 56, borderRadius: 16, position: "absolute", alignItems: "center", justifyContent: "center", shadowColor: "#208AFF", shadowRadius: 12, shadowOpacity: 0.5, shadowOffset: { width: 0, height: 2 } }, instagram: { left: 15, top: 18, transform: [{ rotate: "-15deg" }] }, facebook: { right: 15, top: 16, transform: [{ rotate: "15deg" }] }, leaf: { left: 0, top: 108, backgroundColor: "#062D30", borderWidth: 1, borderColor: "#1DAA87", transform: [{ rotate: "10deg" }] }, broker: { right: 0, bottom: 30, backgroundColor: C.white, transform: [{ rotate: "15deg" }] } });