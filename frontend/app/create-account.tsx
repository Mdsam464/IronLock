import { useState } from "react";
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import { AUTH } from "@/src/lib/auth-theme";
import { GoogleG } from "@/src/components/GoogleG";
import { doGoogle, finishAuth } from "@/src/lib/auth-actions";
import { requestPhoneOtp, verifyPhoneOtp, isIndianRegion } from "@/src/lib/phone-auth";

export default function CreateAccount() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"provider" | "phone" | "phoneCode">("provider");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");

  const skip = () => router.replace("/" as any);

  const sendPhone = async () => {
    setBusy(true);
    try { await requestPhoneOtp(phone); setStep("phoneCode"); }
    catch (e: any) { Alert.alert("Couldn't send code", e?.message || "Phone sign-in needs a device build."); }
    finally { setBusy(false); }
  };
  const verifyPhone = async () => {
    setBusy(true);
    try { await verifyPhoneOtp(code); await finishAuth(router); }
    catch (e: any) { Alert.alert("Wrong code", e?.message || "Try again."); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
      <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.topRow}>
          <Pressable hitSlop={12} onPress={() => (step === "provider" ? router.back() : setStep("provider"))} testID="back">
            <Ionicons name="chevron-back" size={26} color={AUTH.navy} />
          </Pressable>
          {step === "provider" && (
            <Pressable hitSlop={12} onPress={skip} testID="skip-btn"><Text style={styles.skip}>Skip</Text></Pressable>
          )}
        </View>

        <Text style={styles.heading}>Create your account</Text>
        <Text style={styles.sub}>Sync your streaks, blocklists and premium across all your devices.</Text>

        {step === "provider" && (
          <View style={{ flex: 1 }}>
            <Pressable onPress={() => doGoogle(router, setBusy)} disabled={busy} testID="google-btn" style={({ pressed }) => [pressed && { opacity: 0.92 }, { marginTop: 30 }]}>
              <LinearGradient colors={[AUTH.brand, AUTH.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
                {busy ? <ActivityIndicator color="#FFF" /> : (<><GoogleGWhiteBg /><Text style={styles.primaryText}>Continue with Google</Text></>)}
              </LinearGradient>
            </Pressable>

            <View style={styles.orRow}><View style={styles.line} /><Text style={styles.or}>OR</Text><View style={styles.line} /></View>

            <Pressable onPress={() => router.push("/welcome-back" as any)} testID="email-row" style={({ pressed }) => [styles.row, pressed && { opacity: 0.92 }]}>
              <View style={[styles.rowIcon, { backgroundColor: AUTH.brand }]}><Ionicons name="mail" size={20} color="#FFFFFF" /></View>
              <Text style={styles.rowText}>Continue with Email</Text>
            </Pressable>
            <Pressable onPress={() => setStep("phone")} testID="phone-row" style={({ pressed }) => [styles.row, pressed && { opacity: 0.92 }]}>
              <View style={[styles.rowIcon, { backgroundColor: AUTH.brand }]}><Ionicons name="phone-portrait" size={20} color="#FFFFFF" /></View>
              <Text style={styles.rowText}>Continue with Phone {isIndianRegion() ? "(India)" : ""}</Text>
            </Pressable>

            <View style={{ flex: 1 }} />
            <Text style={styles.terms}>By continuing, you agree to our{"\n"}
              <Text style={styles.link} onPress={() => router.push("/privacy-policy" as any)}>Privacy Policy</Text>
              <Text> and </Text>
              <Text style={styles.link} onPress={() => router.push("/terms-of-service" as any)}>Terms of Service.</Text>
            </Text>
          </View>
        )}

        {step !== "provider" && (
          <View style={styles.card}>
            {step === "phone" ? (
              <>
                <Text style={styles.label}>Phone number</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="call-outline" size={18} color={AUTH.muted} />
                  <TextInput value={phone} onChangeText={setPhone} placeholder="+91 98765 43210" placeholderTextColor={AUTH.muted} keyboardType="phone-pad" style={styles.input} testID="phone-input" />
                </View>
                <PrimaryBtn busy={busy} label="Send Code" onPress={sendPhone} />
              </>
            ) : (
              <>
                <Text style={styles.label}>Enter the 6-digit code</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="keypad-outline" size={18} color={AUTH.muted} />
                  <TextInput value={code} onChangeText={setCode} placeholder="123456" placeholderTextColor={AUTH.muted} keyboardType="number-pad" maxLength={6} style={styles.input} testID="phone-code-input" />
                </View>
                <PrimaryBtn busy={busy} label="Verify & Continue" onPress={verifyPhone} />
              </>
            )}
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function GoogleGWhiteBg() {
  return <View style={styles.gWrap}><GoogleG size={16} /></View>;
}
function PrimaryBtn({ busy, label, onPress }: { busy: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={busy} style={({ pressed }) => [pressed && { opacity: 0.92 }]}>
      <LinearGradient colors={[AUTH.brand, AUTH.brandDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.primaryBtn, { marginTop: 18 }]}>
        {busy ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryText}>{label}</Text>}
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH.bg },
  root: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  skip: { color: AUTH.muted, fontSize: 15, fontWeight: "600" },
  heading: { fontSize: 30, fontWeight: "800", color: AUTH.navy, marginTop: 26 },
  sub: { fontSize: 15, color: AUTH.text, marginTop: 10, lineHeight: 22 },
  primaryBtn: { height: 58, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  primaryText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  gWrap: { width: 26, height: 26, borderRadius: 13, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  orRow: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 22 },
  line: { flex: 1, height: 1, backgroundColor: "#DCE6F2" },
  or: { color: AUTH.muted, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: AUTH.card, borderWidth: 1, borderColor: AUTH.border, borderRadius: 14, paddingHorizontal: 16, height: 62, marginBottom: 14 },
  rowIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowText: { color: AUTH.navy, fontSize: 15, fontWeight: "700" },
  terms: { textAlign: "center", color: AUTH.muted, fontSize: 12, lineHeight: 19 },
  link: { color: AUTH.brand, fontWeight: "700" },
  card: { backgroundColor: AUTH.card, borderRadius: 18, borderWidth: 1, borderColor: AUTH.border, padding: 18, marginTop: 28 },
  label: { fontSize: 13, fontWeight: "700", color: AUTH.navy, marginBottom: 8 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: AUTH.border, borderRadius: 12, paddingHorizontal: 14, height: 52, backgroundColor: "#FBFCFE" },
  input: { flex: 1, fontSize: 15, color: AUTH.navy },
});
