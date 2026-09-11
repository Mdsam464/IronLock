import { View, Text, StyleSheet, Pressable, Image } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import { AUTH } from "@/src/lib/auth-theme";

// Small decorative ray around the success badge.
function Ray({ deg, color }: { deg: number; color: string }) {
  return (
    <View style={[styles.rayWrap, { transform: [{ rotate: `${deg}deg` }] }]}>
      <View style={[styles.ray, { backgroundColor: color }]} />
    </View>
  );
}

export default function AllSet() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const rays = [
    { d: 0, c: "#60A5FA" }, { d: 45, c: "#34D399" }, { d: 90, c: "#60A5FA" },
    { d: 135, c: "#93C5FD" }, { d: 180, c: "#34D399" }, { d: 225, c: "#60A5FA" },
    { d: 270, c: "#93C5FD" }, { d: 315, c: "#34D399" },
  ];

  return (
    <View style={[styles.root, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 20 }]}>
      <View style={styles.badgeArea}>
        {rays.map((r, i) => <Ray key={i} deg={r.d} color={r.c} />)}
        <LinearGradient colors={["#34D399", "#12B981"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.badge}>
          <Ionicons name="checkmark" size={52} color="#FFFFFF" />
        </LinearGradient>
      </View>

      <Text style={styles.heading}>You&apos;re all set!</Text>
      <Text style={styles.sub}>Your account has been verified. Start blocking distractions and reclaim your time.</Text>

      <Pressable onPress={() => router.replace("/" as any)} testID="go-dashboard" style={({ pressed }) => [pressed && { opacity: 0.92 }, styles.btnWrap]}>
        <LinearGradient colors={[AUTH.brand, AUTH.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
          <Text style={styles.primaryText}>Go to Dashboard</Text>
          <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        </LinearGradient>
      </Pressable>

      <View style={{ flex: 1 }} />
      <Image source={require("@/assets/images/vault-mountain.png")} style={styles.mountain} resizeMode="contain" />
      <Text style={styles.footer}>Focus today. Build tomorrow.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 28, alignItems: "center" },
  badgeArea: { width: 180, height: 180, alignItems: "center", justifyContent: "center" },
  badge: { width: 108, height: 108, borderRadius: 54, alignItems: "center", justifyContent: "center", shadowColor: "#12B981", shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  rayWrap: { position: "absolute", width: 180, height: 180, alignItems: "center" },
  ray: { width: 4, height: 16, borderRadius: 2, marginTop: 6 },
  heading: { fontSize: 28, fontWeight: "800", color: AUTH.navy, marginTop: 18 },
  sub: { fontSize: 15, color: AUTH.text, marginTop: 12, lineHeight: 23, textAlign: "center" },
  btnWrap: { alignSelf: "stretch", marginTop: 30 },
  primaryBtn: { height: 58, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  primaryText: { color: "#FFFFFF", fontSize: 17, fontWeight: "700" },
  mountain: { width: 220, height: 120 },
  footer: { color: AUTH.muted, fontSize: 13, marginTop: 8 },
});
