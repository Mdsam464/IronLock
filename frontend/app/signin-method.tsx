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

export default function SigninMethod() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    void isAppleAuthAvailable().then(setAppleAvailable);
  }, []);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <Pressable hitSlop={12} onPress={() => router.back()} testID="back">
        <Ionicons name="chevron-back" size={26} color={AUTH.navy} />
      </Pressable>

      <Text style={styles.heading}>Choose your sign-in method</Text>
      <Text style={styles.sub}>For better security, please verify your identity.</Text>

      <View style={{ height: 22 }} />

      {appleAvailable && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={16}
          style={styles.appleBtn}
          onPress={() => doApple(router, setBusy)}
          testID="apple-row"
        />
      )}


      <Pressable onPress={() => doGoogle(router, setBusy)} disabled={busy} testID="google-row" style={({ pressed }) => [styles.row, styles.rowActive, pressed && { opacity: 0.92 }]}>
        <GoogleG size={26} />
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Continue with Google</Text>
          <Text style={styles.rowSub}>Fast and secure</Text>
        </View>
        {busy ? <ActivityIndicator color={AUTH.brand} /> : <Ionicons name="chevron-forward" size={20} color={AUTH.muted} />}
      </Pressable>

      <Pressable onPress={() => router.push("/welcome-back" as any)} testID="email-row" style={({ pressed }) => [styles.row, pressed && { opacity: 0.92 }]}>
        <View style={[styles.iconBox, { backgroundColor: AUTH.brand }]}><Ionicons name="mail" size={20} color="#FFFFFF" /></View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Continue with Email</Text>
          <Text style={styles.rowSub}>Use your email and password</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={AUTH.muted} />
      </Pressable>

      <Pressable onPress={() => router.push("/create-account" as any)} testID="phone-row" style={({ pressed }) => [styles.row, pressed && { opacity: 0.92 }]}>
        <View style={[styles.iconBox, { backgroundColor: AUTH.brand }]}><Ionicons name="phone-portrait" size={20} color="#FFFFFF" /></View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Continue with Phone</Text>
          <Text style={styles.rowSub}>We&apos;ll send a verification code</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={AUTH.muted} />
      </Pressable>

      <View style={styles.secureRow}>
        <Ionicons name="lock-closed" size={14} color={AUTH.muted} />
        <Text style={styles.secureText}>Your data is always private and secure.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  appleBtn: { height: 56, marginBottom: 16 },
  heading: { fontSize: 27, fontWeight: "800", color: AUTH.navy, marginTop: 22 },
  sub: { fontSize: 15, color: AUTH.text, marginTop: 10, lineHeight: 22 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: AUTH.card, borderWidth: 1, borderColor: AUTH.border, borderRadius: 16, paddingHorizontal: 16, height: 78, marginBottom: 16 },
  rowActive: { borderColor: AUTH.brand, borderWidth: 2 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1 },
  rowTitle: { color: AUTH.navy, fontSize: 16, fontWeight: "700" },
  rowSub: { color: AUTH.muted, fontSize: 13, marginTop: 3 },
  secureRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 20 },
  secureText: { color: AUTH.muted, fontSize: 13 },
});
