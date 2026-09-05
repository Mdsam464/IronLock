// Signup screen — skippable. Shown once after onboarding OR opened from
// Settings → "Create account". White background, IronLock-blue buttons,
// two providers only: Google Sign-In and Email + 6-digit OTP.
//
// Skipping is the same as "continue as guest" — the local device_id keeps
// working, guest lock limits still apply, and the user can sign in later
// from Settings. On successful sign-in we route to /paywall (unchanged
// existing flow — /paywall auto-bounces to /(tabs) if premium is active).
import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";

import { signInWithGoogle, requestEmailOtp, verifyEmailOtp } from "@/src/lib/auth";
import {
  requestPhoneOtp,
  verifyPhoneOtp,
  resetPhoneAuth,
  isIndianRegion,
  normalizeIndianPhone,
} from "@/src/lib/phone-auth";
import { mixpanel } from "@/src/lib/mixpanel";
import { markSignupSeen } from "@/src/lib/onboarding-store";
import { radii } from "@/src/lib/theme";

// IronLock brand blue — hard-coded here so this screen keeps its
// signature white/blue look even if theme tokens change later.
const BRAND = "#2E7CF6";
const BRAND_DARK = "#1E63D6";
const TEXT_DARK = "#0F172A";
const TEXT_MID = "#475569";
const TEXT_LIGHT = "#94A3B8";
const BORDER = "#E2E8F0";
const SURFACE = "#F8FAFC";

type Step = "provider" | "email" | "code" | "phone" | "phoneCode";

export default function SignupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string }>();
  const fromOnboarding = params.from === "onboarding";

  const [step, setStep] = useState<Step>("provider");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  // Phone-auth state — separate from email state so the two flows
  // can be entered independently without stomping each other.
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneE164, setPhoneE164] = useState<string | null>(null);
  const [phoneOtp, setPhoneOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const otpInputRef = useRef<TextInput>(null);
  const phoneOtpInputRef = useRef<TextInput>(null);
  // India-only gate — computed ONCE on mount. Users outside India
  // (e.g. a US region setting) never see the "Sign in with Phone"
  // button. The backend enforces the same +91 rule server-side.
  const [showPhoneOption] = useState<boolean>(() => isIndianRegion());

  useEffect(() => {
    mixpanel.track("signup_screen_view", { from: params.from ?? "settings" });
  }, [params.from]);

  useEffect(() => () => {
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
  }, []);

  const startCooldown = useCallback((secs: number) => {
    setCooldown(secs);
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    cooldownTimerRef.current = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) {
          if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  }, []);

  const routeAfterSignIn = useCallback(async () => {
    try { await markSignupSeen(); } catch { /* noop */ }
    // Same post-signup routing whether they came from onboarding or Settings.
    // /paywall self-heals if already premium.
    if (fromOnboarding) router.replace("/paywall");
    else router.back();
  }, [fromOnboarding, router]);

  const doSkip = useCallback(async () => {
    mixpanel.track("signup_skipped", { from: params.from ?? "settings", step });
    try { await markSignupSeen(); } catch { /* noop */ }
    if (fromOnboarding) router.replace("/paywall");
    else router.back();
  }, [fromOnboarding, params.from, router, step]);

  const doGoogle = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const s = await signInWithGoogle();
      mixpanel.track("signup_success", { provider: "google", from: params.from ?? "settings" });
      Alert.alert(
        "Welcome, " + (s.user.name || s.user.email || "friend"),
        "Your IronLock data will sync across devices linked to this account.",
      );
      await routeAfterSignIn();
    } catch (e: any) {
      const msg = e?.message || "Sign-in failed";
      if (msg.toLowerCase().includes("cancel")) {
        // user canceled — silent
      } else if (msg.toLowerCase().includes("native build") || msg.toLowerCase().includes("web preview")) {
        setError("Google Sign-In requires the Android app. Try Email instead.");
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  }, [params.from, routeAfterSignIn]);

  const doRequestOtp = useCallback(async () => {
    const trimmed = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
      setError("Please enter a valid email address");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const r = await requestEmailOtp(trimmed);
      startCooldown(r.cooldown_sec ?? 60);
      mixpanel.track("signup_otp_requested", { from: params.from ?? "settings" });
      setStep("code");
      setTimeout(() => otpInputRef.current?.focus(), 250);
    } catch (e: any) {
      setError(e?.message || "Failed to send code");
    } finally {
      setBusy(false);
    }
  }, [email, params.from, startCooldown]);

  const doVerifyOtp = useCallback(async () => {
    const code = otp.trim();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const s = await verifyEmailOtp(email.trim().toLowerCase(), code);
      mixpanel.track("signup_success", { provider: "email", from: params.from ?? "settings" });
      Alert.alert("Welcome!", `Signed in as ${s.user.email}.`);
      await routeAfterSignIn();
    } catch (e: any) {
      setError(e?.message || "Verification failed");
    } finally {
      setBusy(false);
    }
  }, [email, otp, params.from, routeAfterSignIn]);

  const doResend = useCallback(() => {
    if (cooldown > 0) return;
    setOtp("");
    doRequestOtp();
  }, [cooldown, doRequestOtp]);

  const changeEmail = useCallback(() => {
    setStep("email");
    setOtp("");
    setError(null);
  }, []);

  // ---- Phone OTP handlers ----
  // The `busy` / `cooldown` / `error` state is SHARED with the email
  // flow because only one flow can be active at a time (the two paths
  // don't visually coexist — they alternate via `step`).
  const doRequestPhoneOtp = useCallback(async () => {
    const e164 = normalizeIndianPhone(phoneInput);
    if (!e164) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const { e164: verifiedE164 } = await requestPhoneOtp(e164);
      setPhoneE164(verifiedE164);
      startCooldown(60);
      mixpanel.track("signup_phone_otp_requested", { from: params.from ?? "settings" });
      setStep("phoneCode");
      setTimeout(() => phoneOtpInputRef.current?.focus(), 250);
    } catch (e: any) {
      const msg = String(e?.message || "").toLowerCase();
      if (msg === "native_build_required") {
        setError("Phone sign-in only works on the installed Android app.");
      } else if (msg === "invalid_number") {
        setError("That doesn't look like a valid Indian mobile.");
      } else if (msg === "too_many_requests") {
        setError("Too many attempts. Try again in a few minutes.");
      } else {
        setError(e?.message || "Failed to send SMS. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }, [phoneInput, params.from, startCooldown]);

  const doVerifyPhoneOtp = useCallback(async () => {
    const code = phoneOtp.trim();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from the SMS.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const s = await verifyPhoneOtp(code);
      mixpanel.track("signup_success", { provider: "phone", from: params.from ?? "settings" });
      Alert.alert("Welcome!", `Signed in as ${s.user.phone_number}.`);
      await routeAfterSignIn();
    } catch (e: any) {
      const msg = String(e?.message || "").toLowerCase();
      if (msg === "invalid_code") setError("Incorrect code. Please check the SMS.");
      else if (msg === "code_expired") setError("That code expired. Tap Resend for a new one.");
      else if (msg === "region_not_supported") setError("Phone sign-in is only available for Indian (+91) numbers.");
      else setError(e?.message || "Verification failed");
    } finally {
      setBusy(false);
    }
  }, [phoneOtp, params.from, routeAfterSignIn]);

  const doResendPhone = useCallback(() => {
    if (cooldown > 0) return;
    setPhoneOtp("");
    resetPhoneAuth();
    void doRequestPhoneOtp();
  }, [cooldown, doRequestPhoneOtp]);

  const changePhone = useCallback(() => {
    setStep("phone");
    setPhoneOtp("");
    setPhoneE164(null);
    resetPhoneAuth();
    setError(null);
  }, []);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        {/* Header — brand-mark left, skip right */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <View style={styles.brandBar} />
              <View style={[styles.brandBar, styles.brandBarShort]} />
            </View>
            <Text style={styles.brandText}>IRONLOCK</Text>
          </View>
          <Pressable
            hitSlop={12}
            onPress={doSkip}
            style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.6 }]}
            testID="signup-skip-btn"
          >
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {step === "provider" && (
            <View>
              <Text style={styles.title} testID="signup-title">Create your account</Text>
              <Text style={styles.subtitle}>
                Sync your streaks, blocklists, and Premium across devices. It&apos;s optional — you can keep using IronLock as a guest.
              </Text>

              <Pressable
                onPress={doGoogle}
                disabled={busy}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed, busy && { opacity: 0.6 }]}
                testID="signup-google-btn"
              >
                {busy ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.primaryBtnText}>Continue with Google</Text>
                )}
              </Pressable>

              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>or</Text>
                <View style={styles.dividerLine} />
              </View>

              <Pressable
                onPress={() => setStep("email")}
                disabled={busy}
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.secondaryBtnPressed]}
                testID="signup-email-btn"
              >
                <Text style={styles.secondaryBtnText}>Continue with Email</Text>
              </Pressable>

              {/* Phone sign-in — India only. Hidden entirely for
                  users whose device region is not IN so we don't
                  advertise a feature they can't use. */}
              {showPhoneOption && (
                <Pressable
                  onPress={() => { setStep("phone"); setError(null); }}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    { marginTop: 12 },
                    pressed && styles.secondaryBtnPressed,
                  ]}
                  testID="signup-phone-btn"
                >
                  <Text style={styles.secondaryBtnText}>Continue with Phone (India)</Text>
                </Pressable>
              )}

              {error && <Text style={styles.errorText}>{error}</Text>}

              <Text style={styles.footNote}>
                By continuing you agree to our privacy-first policy. IronLock never sells your data.
              </Text>
            </View>
          )}

          {step === "email" && (
            <View>
              <Text style={styles.title}>What&apos;s your email?</Text>
              <Text style={styles.subtitle}>
                We&apos;ll send a 6-digit code to sign you in. No password needed.
              </Text>

              <TextInput
                value={email}
                onChangeText={(t) => { setEmail(t); if (error) setError(null); }}
                placeholder="you@example.com"
                placeholderTextColor={TEXT_LIGHT}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                editable={!busy}
                style={styles.input}
                testID="signup-email-input"
                onSubmitEditing={doRequestOtp}
                returnKeyType="send"
              />

              <Pressable
                onPress={doRequestOtp}
                disabled={busy}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed, busy && { opacity: 0.6 }]}
                testID="signup-request-otp-btn"
              >
                {busy ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.primaryBtnText}>Send Code</Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => { setStep("provider"); setError(null); }}
                style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.linkText}>← Back</Text>
              </Pressable>

              {error && <Text style={styles.errorText}>{error}</Text>}
            </View>
          )}

          {step === "code" && (
            <View>
              <Text style={styles.title}>Enter your code</Text>
              <Text style={styles.subtitle}>
                We sent a 6-digit code to{" "}
                <Text style={{ fontWeight: "700", color: TEXT_DARK }}>{email}</Text>
                . It expires in 10 minutes.
              </Text>

              <TextInput
                ref={otpInputRef}
                value={otp}
                onChangeText={(t) => {
                  const digitsOnly = t.replace(/\D/g, "").slice(0, 6);
                  setOtp(digitsOnly);
                  if (error) setError(null);
                }}
                placeholder="123456"
                placeholderTextColor={TEXT_LIGHT}
                keyboardType="number-pad"
                autoCapitalize="none"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                maxLength={6}
                editable={!busy}
                style={[styles.input, styles.otpInput]}
                testID="signup-otp-input"
                onSubmitEditing={doVerifyOtp}
                returnKeyType="done"
              />

              <Pressable
                onPress={doVerifyOtp}
                disabled={busy || otp.length !== 6}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && styles.primaryBtnPressed,
                  (busy || otp.length !== 6) && { opacity: 0.6 },
                ]}
                testID="signup-verify-otp-btn"
              >
                {busy ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.primaryBtnText}>Verify & Sign In</Text>
                )}
              </Pressable>

              <View style={styles.resendRow}>
                <Pressable
                  onPress={doResend}
                  disabled={cooldown > 0 || busy}
                  style={({ pressed }) => [
                    styles.linkBtn,
                    pressed && cooldown === 0 && { opacity: 0.6 },
                  ]}
                >
                  <Text
                    style={[
                      styles.linkText,
                      (cooldown > 0 || busy) && { color: TEXT_LIGHT },
                    ]}
                  >
                    {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                  </Text>
                </Pressable>
                <Text style={styles.dot}>·</Text>
                <Pressable
                  onPress={changeEmail}
                  disabled={busy}
                  style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.6 }]}
                >
                  <Text style={styles.linkText}>Change email</Text>
                </Pressable>
              </View>

              {error && <Text style={styles.errorText}>{error}</Text>}
            </View>
          )}

          {step === "phone" && (
            <View>
              <Text style={styles.title}>What&apos;s your mobile number?</Text>
              <Text style={styles.subtitle}>
                We&apos;ll SMS a 6-digit code to sign you in. India (+91) only.
              </Text>

              <View style={styles.phoneRow}>
                <View style={styles.phonePrefixWrap}>
                  <Text style={styles.phonePrefixText}>+91</Text>
                </View>
                <TextInput
                  value={phoneInput}
                  onChangeText={(t) => {
                    // Allow digits + spaces only; strip everything else.
                    const clean = t.replace(/[^\d\s]/g, "");
                    setPhoneInput(clean);
                    if (error) setError(null);
                  }}
                  placeholder="98765 43210"
                  placeholderTextColor={TEXT_LIGHT}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  textContentType="telephoneNumber"
                  maxLength={13}
                  editable={!busy}
                  style={[styles.input, styles.phoneInput]}
                  testID="signup-phone-input"
                  onSubmitEditing={doRequestPhoneOtp}
                  returnKeyType="send"
                />
              </View>

              <Pressable
                onPress={doRequestPhoneOtp}
                disabled={busy}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && styles.primaryBtnPressed,
                  busy && { opacity: 0.6 },
                ]}
                testID="signup-request-phone-otp-btn"
              >
                {busy ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.primaryBtnText}>Send SMS Code</Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => { setStep("provider"); setError(null); }}
                style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.linkText}>← Back</Text>
              </Pressable>

              {error && <Text style={styles.errorText}>{error}</Text>}
            </View>
          )}

          {step === "phoneCode" && (
            <View>
              <Text style={styles.title}>Enter your code</Text>
              <Text style={styles.subtitle}>
                We sent a 6-digit code to{" "}
                <Text style={{ fontWeight: "700", color: TEXT_DARK }}>{phoneE164 ?? ""}</Text>
                . It expires in 5 minutes.
              </Text>

              <TextInput
                ref={phoneOtpInputRef}
                value={phoneOtp}
                onChangeText={(t) => {
                  const digitsOnly = t.replace(/\D/g, "").slice(0, 6);
                  setPhoneOtp(digitsOnly);
                  if (error) setError(null);
                }}
                placeholder="123456"
                placeholderTextColor={TEXT_LIGHT}
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                maxLength={6}
                editable={!busy}
                style={[styles.input, styles.otpInput]}
                testID="signup-phone-otp-input"
                onSubmitEditing={doVerifyPhoneOtp}
                returnKeyType="done"
              />

              <Pressable
                onPress={doVerifyPhoneOtp}
                disabled={busy || phoneOtp.length !== 6}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && styles.primaryBtnPressed,
                  (busy || phoneOtp.length !== 6) && { opacity: 0.6 },
                ]}
                testID="signup-verify-phone-otp-btn"
              >
                {busy ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.primaryBtnText}>Verify & Sign In</Text>
                )}
              </Pressable>

              <View style={styles.resendRow}>
                <Pressable
                  onPress={doResendPhone}
                  disabled={cooldown > 0 || busy}
                  style={({ pressed }) => [
                    styles.linkBtn,
                    pressed && cooldown === 0 && { opacity: 0.6 },
                  ]}
                >
                  <Text
                    style={[
                      styles.linkText,
                      (cooldown > 0 || busy) && { color: TEXT_LIGHT },
                    ]}
                  >
                    {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                  </Text>
                </Pressable>
                <Text style={styles.dot}>·</Text>
                <Pressable
                  onPress={changePhone}
                  disabled={busy}
                  style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.6 }]}
                >
                  <Text style={styles.linkText}>Change number</Text>
                </Pressable>
              </View>

              {error && <Text style={styles.errorText}>{error}</Text>}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#FFFFFF" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingTop: 8,
    paddingBottom: 4,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: { width: 28, height: 28, justifyContent: "center", alignItems: "center" },
  brandBar: { width: 20, height: 3, backgroundColor: BRAND, marginVertical: 2, borderRadius: 2 },
  brandBarShort: { width: 12 },
  brandText: {
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 2,
    color: TEXT_DARK,
  },
  skipBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
  },
  skipText: {
    fontSize: 14,
    fontWeight: "700",
    color: TEXT_MID,
  },
  body: {
    paddingHorizontal: 24,
    paddingTop: 40,
    paddingBottom: 40,
    flexGrow: 1,
  },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: TEXT_DARK,
    letterSpacing: -0.5,
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 15,
    color: TEXT_MID,
    lineHeight: 22,
    marginBottom: 28,
  },
  primaryBtn: {
    backgroundColor: BRAND,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
    shadowColor: BRAND,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  primaryBtnPressed: { backgroundColor: BRAND_DARK },
  primaryBtnText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  secondaryBtn: {
    backgroundColor: "#FFFFFF",
    borderRadius: radii.pill,
    paddingVertical: 15,
    borderWidth: 1.5,
    borderColor: BRAND,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
  },
  secondaryBtnPressed: { backgroundColor: "#EFF6FF" },
  secondaryBtnText: { color: BRAND, fontSize: 16, fontWeight: "700" },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 20,
    gap: 12,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: BORDER },
  dividerText: { fontSize: 12, color: TEXT_LIGHT, fontWeight: "600", textTransform: "uppercase", letterSpacing: 1 },
  input: {
    backgroundColor: SURFACE,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: TEXT_DARK,
    marginBottom: 20,
    minHeight: 52,
  },
  otpInput: {
    fontSize: 24,
    letterSpacing: 8,
    textAlign: "center",
    fontWeight: "700",
  },
  // Phone-input row: `+91` chip on the left, 10-digit field on the right.
  // Wrapping in a row lets us share the same border/height treatment as
  // the plain `input` style so the two entry surfaces feel identical.
  phoneRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 8,
    marginBottom: 20,
  },
  phonePrefixWrap: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 16,
    backgroundColor: SURFACE,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    minWidth: 68,
    minHeight: 52,
  },
  phonePrefixText: {
    fontSize: 16,
    fontWeight: "700",
    color: TEXT_DARK,
    letterSpacing: 0.5,
  },
  phoneInput: {
    flex: 1,
    marginBottom: 0,
    letterSpacing: 2,
    fontWeight: "600",
  },
  linkBtn: { paddingVertical: 8, paddingHorizontal: 6, alignItems: "center" },
  linkText: { color: BRAND, fontSize: 14, fontWeight: "600" },
  resendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 12,
  },
  dot: { color: TEXT_LIGHT, fontSize: 14 },
  errorText: {
    color: "#DC2626",
    fontSize: 14,
    fontWeight: "600",
    marginTop: 16,
    textAlign: "center",
  },
  footNote: {
    color: TEXT_LIGHT,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 32,
  },
});
