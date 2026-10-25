import { useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Stop } from "react-native-svg";
import { P } from "./premium-ui";

export function HeroIllustration() {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  return <View style={s.hero}>
    <Image key={attempt} testID="premium-artwork-1" source={require("@/src/assets/premium/premium-hero-hd.png")} style={s.heroImage} resizeMode="contain" accessibilityLabel="Original IronLock lock and trading-app illustration" onLoad={() => setState("ready")} onError={() => setState("error")} />
    {state === "loading" && <ActivityIndicator testID="premium-illustration-loading" color={P.cyan} style={s.imageStatus} />}
    {state === "error" && <View style={s.imageStatus}><Text testID="premium-image-error" style={s.errorText}>{"Illustration couldn't load."}</Text><Pressable testID="premium-image-retry" accessibilityRole="button" onPress={() => { setState("loading"); setAttempt(n => n + 1); }} style={s.retry}><Text testID="premium-image-retry-label" style={s.errorText}>Retry artwork</Text></Pressable></View>}
    <LinearGradient pointerEvents="none" colors={["#03123200", P.deep]} style={s.fade} />
  </View>;
}

export function CelebrationIllustration() {
  return <View testID="premium-celebration-art" accessibilityLabel="Celebration confetti" style={s.celebration}>
    <Svg width="150" height="150" viewBox="0 0 150 150">
      <Defs><SvgGradient id="party" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#FFE56B" /><Stop offset="1" stopColor="#FFB315" /></SvgGradient></Defs>
      <Path d="M29 124L51 60L96 96Z" fill="url(#party)" />
      <Path d="M43 84L39 96L67 108L82 102Z" fill="#F59926" />
      <Path d="M33 111L29 124L45 118Z" fill="#EE8B1F" />
      <Path d="M51 60Q69 53 96 96Q80 107 51 60" fill="#FFC34B" />
      <Path d="M58 66Q68 77 81 84" fill="none" stroke="#F48721" strokeWidth="4" />
      <Path d="M81 62Q103 48 95 26M87 77Q110 61 125 75M71 62Q61 47 74 38" fill="none" stroke="#16A0FA" strokeWidth="5" strokeLinecap="round" />
      <Path d="M95 66Q110 58 108 48M75 52Q81 35 78 28" fill="none" stroke="#FF5663" strokeWidth="4" strokeLinecap="round" />
      <Path d="M119 29L113 39M43 34L50 41M126 103L134 107" stroke="#F95861" strokeWidth="5" strokeLinecap="round" />
      <Path d="M28 69L33 65M127 54L134 51M111 120L116 126" stroke="#AABC70" strokeWidth="5" strokeLinecap="round" />
      <Circle cx="74" cy="20" r="3.5" fill="#16A0FA" /><Circle cx="111" cy="95" r="3" fill="#FBA925" /><Circle cx="49" cy="55" r="3" fill="#FFD555" />
    </Svg>
  </View>;
}

export function PhoneIllustration() {
  return <View testID="premium-notification-phone" style={s.phone}>
    <View style={s.phoneTop}><Text testID="premium-phone-example-label" style={s.phoneTime}>Notification preview</Text><Ionicons name="notifications" size={16} color={P.white} /></View>
    <View style={s.phoneScreen}><View style={s.phoneBrand}><Ionicons name="lock-closed" color={P.blue} size={19} /><Text testID="premium-phone-brand" style={s.phoneBrandText}>IronLock</Text></View>
      {([2, 1] as const).map(days => <View key={days} style={s.notification}>
        <Ionicons name="alarm-outline" color={P.red} size={21} />
        <View style={s.notificationCopy}><Text testID={`premium-notification-title-${days}`} style={s.notificationTitle}>{days === 2 ? "Trial ending in 2 days" : "Trial ending tomorrow"}</Text><Text testID={days === 2 ? "premium-reminder-example-two-days" : "premium-reminder-example-one-day"} style={s.notificationText}>{days === 2 ? "Your IronLock free trial ends in 2 days." : "Your free trial ends tomorrow."} No automatic charge.</Text></View>
      </View>)}
    </View>
  </View>;
}
const s = StyleSheet.create({
  hero: { width: "100%", aspectRatio: 1140 / 772, marginTop: 2, marginBottom: 14 }, heroImage: { width: "100%", height: "100%" },
  imageStatus: { position: "absolute", top: "40%", alignSelf: "center" }, errorText: { color: P.white, fontSize: 14 }, retry: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  fade: { position: "absolute", bottom: 0, left: 0, right: 0, height: 24 }, celebration: { alignItems: "center", paddingVertical: 20 },
  phone: { borderWidth: 5, borderColor: "#303F5A", borderRadius: 34, padding: 4, backgroundColor: "#111D35", marginVertical: 6, marginHorizontal: 3 },
  phoneTop: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 13 }, phoneTime: { color: P.white, fontSize: 11, fontWeight: "600" },
  phoneScreen: { backgroundColor: "#EAF2FF", borderRadius: 24, padding: 11, gap: 10 }, phoneBrand: { flexDirection: "row", alignItems: "center", gap: 8, padding: 3 }, phoneBrandText: { fontSize: 15, fontWeight: "700", color: P.ink },
  notification: { backgroundColor: P.white, padding: 11, borderRadius: 14, flexDirection: "row", gap: 8 }, notificationCopy: { flex: 1 }, notificationTitle: { fontSize: 13, lineHeight: 18, fontWeight: "700", color: P.ink, marginBottom: 4 }, notificationText: { fontSize: 12, lineHeight: 17, color: P.secondary },
});