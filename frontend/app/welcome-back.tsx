import { useEffect, useState } from "react";
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as AppleAuthentication from "expo-apple-authentication";

import { AUTH } from "@/src/lib/auth-theme";
import { GoogleG } from "@/src/components/GoogleG";
import { doGoogle, doApple } from "@/src/lib/auth-actions";
import { isAppleAuthAvailable } from "@/src/lib/auth";
import { isIndianRegion } from "@/src/lib/phone-auth";

export default function WelcomeBack() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const showPhoneOption = isIndianRegion();

  useEffect(() => {
    void isAppleAuthAvailable().then(setAppleAvailable);
  }, []);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <Pressable hitSlop={12} onPress={() => router.back()} testID="back">
        <Ionicons name="chevron-back" size={26} color={AUTH.navy} />
      </Pressable>

      <Text style={styles.heading}>Welcome back</Text>
      <Text style={styles.sub}>Sign in to continue and keep your focus on track.</Text>

      <View style={{ height: 28 }} />

      {appleAvailable && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={15}
          style={styles.appleBtn}
          onPress={() => doApple(router, setBusy)}
          testID="apple-btn"
        />
      )}

      <Pressable
        onPress={() => doGoogle(router, setBusy)}
        disabled={busy}
        testID="google-btn"
        style={({ pressed }) => [styles.googleBtn, pressed && { opacity: 0.9 }]}
      >
        {busy ? (
          <ActivityIndicator color={AUTH.brand} />
        ) : (
          <>
            <GoogleG size={20} />
            <Text style={styles.googleText}>Continue with Google</Text>
          </>
        )}
      </Pressable>

      {showPhoneOption && (
        <>
          <View style={styles.orRow}>
            <View style={styles.line} />
            <Text style={styles.or}>OR</Text>
            <View style={styles.line} />
          </View>
          <Pressable
            onPress={() => router.replace("/create-account" as any)}
            testID="phone-btn"
            style={({ pressed }) => [styles.googleBtn, pressed && { opacity: 0.9 }]}
          >
            <Ionicons name="phone-portrait" size={20} color={AUTH.brand} />
            <Text style={styles.googleText}>Continue with Phone (India)</Text>
          </Pressable>
        </>
      )}

      <View style={styles.signupRow}>
        <Text style={styles.muted}>Don&apos;t have an account? </Text>
        <Pressable onPress={() => router.replace("/create-account" as any)}>
          <Text style={styles.link}>Sign Up</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  heading: { fontSize: 30, fontWeight: "800", color: AUTH.navy, marginTop: 22 },
  sub: { fontSize: 15, color: AUTH.text, marginTop: 10, lineHeight: 22 },
  appleBtn: { height: 56, marginBottom: 16 },
  orRow: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 22 },
  line: { flex: 1, height: 1, backgroundColor: "#DCE6F2" },
  or: { color: AUTH.muted, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  googleBtn: {
    height: 56,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: "#CFE0F8",
    backgroundColor: AUTH.card,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  googleText: { color: AUTH.navy, fontSize: 15, fontWeight: "700" },
  signupRow: { flexDirection: "row", justifyContent: "center", marginTop: 26 },
  muted: { color: AUTH.muted, fontSize: 14 },
  link: { color: AUTH.brand, fontSize: 14, fontWeight: "700" },
});
