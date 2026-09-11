import { View, Text, StyleSheet, Pressable, Image } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path, Defs, LinearGradient as SvgGrad, Stop } from "react-native-svg";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { AUTH, WELCOME_SEEN_KEY } from "@/src/lib/auth-theme";

export default function WelcomeIntro() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const go = async (to: "/create-account" | "/signin-method") => {
    try { await AsyncStorage.setItem(WELCOME_SEEN_KEY, "1"); } catch {}
    router.replace(to as any);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      {/* Brand row */}
      <View style={styles.brandRow}>
        <Image source={require("@/assets/images/ironlock-logo.png")} style={styles.logoBox} resizeMode="cover" />
        <View>
          <Text style={styles.brand}>IRONLOCK</Text>
          <Text style={styles.brandTag}>Focus • Block • Achieve</Text>
        </View>
      </View>

      <Text style={styles.heading}>A calmer internet{"\n"}for a more focused you.</Text>
      <Text style={styles.sub}>Block distractions, protect your privacy, and take back your time.</Text>

      {/* Hero — blue gradient shield with a white padlock, ringed by app icons */}
      <View style={styles.hero}>
        {/* soft cloud + orbit backdrop */}
        <View style={styles.cloud} />
        <View style={styles.orbit} />
        <View style={styles.orbit2} />

        {/* Surrounding app icons (spacing kept relative to the shield) */}
        <View style={[styles.iconCircle, { backgroundColor: "#FC2533", top: 24, left: "24%" }]}>
          <Ionicons name="logo-youtube" size={20} color="#FFFFFF" />
        </View>
        <LinearGradient colors={["#FEDA75", "#D62976", "#962FBF"]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={[styles.iconCircle, { top: 16, right: "22%" }]}>
          <Ionicons name="logo-instagram" size={20} color="#FFFFFF" />
        </LinearGradient>
        <View style={[styles.iconCircle, { backgroundColor: "#000000", top: 88, right: "10%" }]}>
          <Ionicons name="logo-tiktok" size={19} color="#FFFFFF" />
        </View>
        <View style={[styles.iconCircle, { backgroundColor: "#007FFB", bottom: 74, left: "18%" }]}>
          <Ionicons name="globe-outline" size={21} color="#FFFFFF" />
        </View>
        <View style={[styles.leaf, { bottom: 58, right: "24%" }]}>
          <Ionicons name="leaf" size={26} color="#44D5B7" />
        </View>

        {/* Shield */}
        <View style={styles.shieldWrap}>
          <Svg width={170} height={150} viewBox="0 0 120 108" style={styles.shieldGlow}>
            <Path
              d="M60 6 L112 20 C112 20 112 56 112 62 C112 86 92 100 60 108 C28 100 8 86 8 62 C8 56 8 20 8 20 Z"
              fill="#BFDCFF"
              opacity={0.5}
            />
          </Svg>
          <Svg width={150} height={134} viewBox="0 0 120 108">
            <Defs>
              <SvgGrad id="shieldGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#5AACFF" />
                <Stop offset="1" stopColor="#3E90FB" />
              </SvgGrad>
            </Defs>
            <Path
              d="M60 6 L112 20 C112 20 112 56 112 62 C112 86 92 100 60 108 C28 100 8 86 8 62 C8 56 8 20 8 20 Z"
              fill="url(#shieldGrad)"
            />
          </Svg>
          <Ionicons name="lock-closed" size={46} color="#FFFFFF" style={styles.shieldLock} />
        </View>
      </View>

      <View style={styles.dots}>
        <View style={[styles.dot, styles.dotActive]} />
        <View style={styles.dot} />
        <View style={styles.dot} />
      </View>

      <Pressable onPress={() => go("/create-account")} testID="welcome-get-started" style={({ pressed }) => [pressed && { opacity: 0.92 }]}>
        <LinearGradient colors={[AUTH.brand, AUTH.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
          <Text style={styles.primaryText}>Get Started</Text>
          <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        </LinearGradient>
      </Pressable>

      <View style={[styles.loginRow, { marginBottom: insets.bottom + 8 }]}>
        <Text style={styles.loginMuted}>Already have an account? </Text>
        <Pressable onPress={() => go("/signin-method")} testID="welcome-login">
          <Text style={styles.loginLink}>Log In</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  logoBox: { width: 52, height: 52, borderRadius: 14 },
  brand: { fontSize: 22, fontWeight: "800", color: AUTH.navy, letterSpacing: 2 },
  brandTag: { fontSize: 12, color: AUTH.muted, marginTop: 2, letterSpacing: 0.5 },
  heading: { fontSize: 26, fontWeight: "800", color: "#131F52", marginTop: 34, lineHeight: 33 },
  sub: { fontSize: 15, color: "#52627E", marginTop: 12, lineHeight: 22 },
  hero: { flex: 1, marginVertical: 16, alignItems: "center", justifyContent: "center", position: "relative" },
  cloud: { position: "absolute", width: 260, height: 200, borderRadius: 130, backgroundColor: "#FFFFFF", opacity: 0.55 },
  orbit: { position: "absolute", width: 260, height: 148, borderRadius: 130, borderWidth: 2, borderColor: "#D6EAFF", transform: [{ rotate: "-16deg" }], opacity: 0.85 },
  orbit2: { position: "absolute", width: 232, height: 176, borderRadius: 116, borderWidth: 2, borderColor: "#E2F0FF", transform: [{ rotate: "24deg" }], opacity: 0.8 },
  shieldWrap: { alignItems: "center", justifyContent: "center", shadowColor: "#2E7CF6", shadowOpacity: 0.28, shadowRadius: 20, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
  shieldGlow: { position: "absolute", top: 14, alignSelf: "center" },
  shieldLock: { position: "absolute", marginTop: 4 },
  iconCircle: { position: "absolute", width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: "#1E3A6B", shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  leaf: { position: "absolute", alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", gap: 7, alignSelf: "center", marginBottom: 20 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#C6D6EC" },
  dotActive: { width: 20, backgroundColor: AUTH.brand },
  primaryBtn: { height: 58, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  primaryText: { color: "#FFFFFF", fontSize: 17, fontWeight: "700" },
  loginRow: { flexDirection: "row", justifyContent: "center", marginTop: 16 },
  loginMuted: { color: AUTH.muted, fontSize: 14 },
  loginLink: { color: AUTH.brand, fontSize: 14, fontWeight: "700" },
});
