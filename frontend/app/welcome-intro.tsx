import { View, Text, StyleSheet, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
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
        <LinearGradient colors={["#3E8BFF", "#1C54D6"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.logoBox}>
          <View style={styles.logoBars}>
            <View style={[styles.bar, { height: 13, backgroundColor: "#9FC2FF" }]} />
            <View style={[styles.bar, { height: 23, backgroundColor: "#FFFFFF" }]} />
            <View style={[styles.bar, { height: 17, backgroundColor: "#C9DEFF" }]} />
          </View>
          <View style={styles.logoHead} />
        </LinearGradient>
        <View>
          <Text style={styles.brand}>IRONLOCK</Text>
          <Text style={styles.brandTag}>Focus • Block • Achieve</Text>
        </View>
      </View>

      <Text style={styles.heading}>A calmer internet{"\n"}for a more focused you.</Text>
      <Text style={styles.sub}>Block distractions, protect your privacy, and take back your time.</Text>

      {/* Hero illustration composed from icons */}
      <View style={styles.hero}>
        <View style={[styles.bubble, { top: 8, left: 40, backgroundColor: "#FF3B30" }]}>
          <Ionicons name="logo-youtube" size={22} color="#FFFFFF" />
        </View>
        <View style={[styles.bubble, styles.bubbleGrad, { top: 4, right: 34 }]}>
          <Ionicons name="logo-instagram" size={22} color="#FFFFFF" />
        </View>
        <View style={[styles.bubble, { bottom: 44, right: 8, backgroundColor: "#111111" }]}>
          <Ionicons name="logo-tiktok" size={20} color="#FFFFFF" />
        </View>
        <View style={[styles.bubble, { bottom: 30, left: 12, backgroundColor: AUTH.brand }]}>
          <Ionicons name="globe-outline" size={22} color="#FFFFFF" />
        </View>
        <View style={[styles.leaf, { bottom: 52, right: 54 }]}>
          <Ionicons name="leaf" size={18} color="#34D399" />
        </View>
        <LinearGradient colors={["#5AA0FF", "#2E7CF6"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.shield}>
          <Ionicons name="lock-closed" size={46} color="#FFFFFF" />
        </LinearGradient>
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
  logoBox: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "flex-end", paddingBottom: 9, overflow: "hidden" },
  logoBars: { flexDirection: "row", alignItems: "flex-end", gap: 3 },
  bar: { width: 7, borderRadius: 3 },
  logoHead: { position: "absolute", top: 9, alignSelf: "center", width: 15, height: 15, borderRadius: 8, backgroundColor: "#FFFFFF" },
  brand: { fontSize: 22, fontWeight: "800", color: AUTH.navy, letterSpacing: 2 },
  brandTag: { fontSize: 12, color: AUTH.muted, marginTop: 2, letterSpacing: 0.5 },
  heading: { fontSize: 26, fontWeight: "800", color: AUTH.navy, marginTop: 34, lineHeight: 33 },
  sub: { fontSize: 15, color: AUTH.text, marginTop: 12, lineHeight: 22 },
  hero: { flex: 1, marginVertical: 16, alignItems: "center", justifyContent: "center" },
  shield: { width: 120, height: 132, borderRadius: 34, alignItems: "center", justifyContent: "center" },
  bubble: { position: "absolute", width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", elevation: 3, shadowColor: "#1E3A6B", shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  bubbleGrad: { backgroundColor: "#E1306C" },
  leaf: { position: "absolute", width: 34, height: 34, borderRadius: 17, backgroundColor: "#D6FBEA", alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", gap: 7, alignSelf: "center", marginBottom: 20 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#C6D6EC" },
  dotActive: { width: 20, backgroundColor: AUTH.brand },
  primaryBtn: { height: 58, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  primaryText: { color: "#FFFFFF", fontSize: 17, fontWeight: "700" },
  loginRow: { flexDirection: "row", justifyContent: "center", marginTop: 16 },
  loginMuted: { color: AUTH.muted, fontSize: 14 },
  loginLink: { color: AUTH.brand, fontSize: 14, fontWeight: "700" },
});
