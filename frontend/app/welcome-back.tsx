import { useState } from "react";
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import { AUTH } from "@/src/lib/auth-theme";
import { GoogleG } from "@/src/components/GoogleG";
import { doGoogle, finishAuth } from "@/src/lib/auth-actions";
import { requestEmailOtp, verifyEmailOtp } from "@/src/lib/auth";

export default function WelcomeBack() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  const sendCode = async () => {
    if (!email.includes("@")) { Alert.alert("Enter your email", "Please enter a valid email address."); return; }
    setBusy(true);
    try { await requestEmailOtp(email); setStep("code"); }
    catch (e: any) { Alert.alert("Couldn't send code", e?.message || "Try again."); }
    finally { setBusy(false); }
  };

  const verify = async () => {
    setBusy(true);
    try { await verifyEmailOtp(email, otp); await finishAuth(router); }
    catch (e: any) { Alert.alert("Wrong code", e?.message || "Try again."); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
      <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
        <Pressable hitSlop={12} onPress={() => (step === "code" ? setStep("email") : router.back())} testID="back">
          <Ionicons name="chevron-back" size={26} color={AUTH.navy} />
        </Pressable>

        <Text style={styles.heading}>Welcome back</Text>
        <Text style={styles.sub}>Sign in to continue and keep your focus on track.</Text>

        <View style={styles.card}>
          <Text style={styles.label}>Email address</Text>
          <View style={styles.inputRow}>
            <Ionicons name="mail-outline" size={18} color={AUTH.muted} />
            <TextInput
              value={email}
              onChangeText={setEmail}
              editable={step === "email"}
              placeholder="you@example.com"
              placeholderTextColor={AUTH.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              style={styles.input}
              testID="email-input"
            />
          </View>

          {step === "email" ? (
            <>
              <Text style={[styles.label, { marginTop: 18 }]}>Password</Text>
              <View style={styles.inputRow}>
                <Ionicons name="lock-closed-outline" size={18} color={AUTH.muted} />
                <TextInput placeholder="Enter your password" placeholderTextColor={AUTH.muted} secureTextEntry={!show} style={styles.input} />
                <Pressable hitSlop={10} onPress={() => setShow((s) => !s)}>
                  <Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={18} color={AUTH.muted} />
                </Pressable>
              </View>
              <Pressable style={styles.forgotWrap} onPress={sendCode}>
                <Text style={styles.forgot}>Forgot password?</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={[styles.label, { marginTop: 18 }]}>Enter the 6-digit code sent to your email</Text>
              <View style={styles.inputRow}>
                <Ionicons name="keypad-outline" size={18} color={AUTH.muted} />
                <TextInput value={otp} onChangeText={setOtp} placeholder="123456" placeholderTextColor={AUTH.muted} keyboardType="number-pad" maxLength={6} style={styles.input} testID="otp-input" />
              </View>
            </>
          )}
        </View>

        <Pressable onPress={step === "email" ? sendCode : verify} disabled={busy} testID="login-btn" style={({ pressed }) => [pressed && { opacity: 0.92 }]}>
          <LinearGradient colors={[AUTH.brand, AUTH.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
            {busy ? <ActivityIndicator color="#FFF" /> : (
              <>
                <Text style={styles.primaryText}>{step === "email" ? "Log In" : "Verify & Continue"}</Text>
                <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
              </>
            )}
          </LinearGradient>
        </Pressable>

        {step === "email" && (
          <>
            <View style={styles.orRow}><View style={styles.line} /><Text style={styles.or}>OR</Text><View style={styles.line} /></View>
            <Pressable onPress={() => doGoogle(router, setBusy)} testID="google-btn" style={({ pressed }) => [styles.googleBtn, pressed && { opacity: 0.9 }]}>
              <GoogleG size={20} />
              <Text style={styles.googleText}>Continue with Google</Text>
            </Pressable>
            <View style={styles.signupRow}>
              <Text style={styles.muted}>Don&apos;t have an account? </Text>
              <Pressable onPress={() => router.replace("/create-account" as any)}><Text style={styles.link}>Sign Up</Text></Pressable>
            </View>
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH.bg },
  root: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  heading: { fontSize: 30, fontWeight: "800", color: AUTH.navy, marginTop: 22 },
  sub: { fontSize: 15, color: AUTH.text, marginTop: 10, lineHeight: 22 },
  card: { backgroundColor: AUTH.card, borderRadius: 18, borderWidth: 1, borderColor: AUTH.border, padding: 18, marginTop: 28 },
  label: { fontSize: 13, fontWeight: "700", color: AUTH.navy, marginBottom: 8 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: AUTH.border, borderRadius: 12, paddingHorizontal: 14, height: 52, backgroundColor: "#FBFCFE" },
  input: { flex: 1, fontSize: 15, color: AUTH.navy },
  forgotWrap: { alignSelf: "flex-end", marginTop: 12 },
  forgot: { color: AUTH.brand, fontSize: 13, fontWeight: "700" },
  primaryBtn: { height: 56, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 22 },
  primaryText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  orRow: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 22 },
  line: { flex: 1, height: 1, backgroundColor: "#DCE6F2" },
  or: { color: AUTH.muted, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  googleBtn: { height: 56, borderRadius: 15, borderWidth: 1.5, borderColor: "#CFE0F8", backgroundColor: AUTH.card, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  googleText: { color: AUTH.navy, fontSize: 15, fontWeight: "700" },
  signupRow: { flexDirection: "row", justifyContent: "center", marginTop: 26 },
  muted: { color: AUTH.muted, fontSize: 14 },
  link: { color: AUTH.brand, fontSize: 14, fontWeight: "700" },
});
