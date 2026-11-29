import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { COLORS } from "@/lib/format";
import {
  PasswordInputWithRules,
  evaluatePassword,
} from "@/components/PasswordStrengthChecklist";

export default function RegisterScreen() {
  const { registerWithOtp } = useAuth();

  // Mobile & OTP State
  const [mobileDigits, setMobileDigits] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [isMobileVerified, setIsMobileVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);

  // User Profile State
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Status & Feedback
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const cleanMobile = mobileDigits.replace(/\D/g, "");
  const formattedMobile = `+91${cleanMobile}`;

  // 1. Send OTP Request
  const handleSendOtp = async () => {
    setError("");
    setInfo("");
    if (cleanMobile.length !== 10) {
      setError("Please enter a valid 10-digit Indian mobile number.");
      return;
    }
    setBusy(true);
    try {
      const res = await mobileApi.sendOtp({
        mobile_number: formattedMobile,
        purpose: "REGISTER",
      });
      setOtpSent(true);
      setCooldown(res.cooldown_seconds || 60);
      setDevOtp(res.dev_otp || null);
      setInfo(`Verification OTP sent to ${res.mobile_number}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send registration OTP.");
    } finally {
      setBusy(false);
    }
  };

  // 2. Verify OTP directly
  const handleVerifyOtp = async () => {
    setError("");
    setInfo("");
    if (otp.trim().length !== 6) {
      setError("Please enter the 6-digit OTP code.");
      return;
    }
    setVerifyingOtp(true);
    try {
      const verify = await mobileApi.verifyOtp({
        mobile_number: formattedMobile,
        otp: otp.trim(),
        purpose: "REGISTER",
      });
      setIsMobileVerified(true);
      setVerificationToken(verify.verification_token || null);
      setInfo("Mobile number verified successfully! Please enter your details.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invalid or expired OTP code.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  // 3. Final Registration Submit
  const handleRegister = async () => {
    setError("");
    if (!isMobileVerified) {
      setError("Please verify your mobile number with OTP first.");
      return;
    }
    if (fullName.trim().length < 2) {
      setError("Enter your full legal or preferred name (min 2 chars).");
      return;
    }
    const passwordRules = evaluatePassword(password);
    if (!passwordRules.isValid) {
      setError("Password does not meet all security requirements.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      await registerWithOtp({
        full_name: fullName.trim(),
        mobile_number: formattedMobile,
        email: email.trim() || undefined,
        password,
        verification_token: verificationToken || undefined,
        otp: otp.trim(),
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed.");
    } finally {
      setBusy(false);
    }
  };

  const passwordRules = evaluatePassword(password);

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brandHeader}>
            <Image
              source={require("../../assets/icon.png")}
              style={styles.brandLogo}
              resizeMode="contain"
            />
            <Text style={styles.brandName}>Join Arthly</Text>
            <Text style={styles.brandSub}>
              {isMobileVerified ? "Step 2 · Create Secure Profile" : "Step 1 · Mobile OTP Verification"}
            </Text>
          </View>

          <View style={styles.card}>
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={COLORS.danger} style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
            {info ? (
              <View style={styles.infoBox}>
                <Ionicons name="checkmark-circle" size={16} color={COLORS.brand} style={{ marginRight: 6 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.infoText}>{info}</Text>
                  {devOtp && (
                    <Text style={styles.devOtpText}>Development Sandbox OTP: {devOtp}</Text>
                  )}
                </View>
              </View>
            ) : null}

            {/* Mobile Number Input with +91 Country Code */}
            <Text style={styles.label}>Mobile Number (India) *</Text>
            <View style={styles.phoneInputRow}>
              <View style={styles.countryCodeBadge}>
                <Text style={styles.countryCodeText}>🇮🇳 +91</Text>
              </View>
              <TextInput
                style={[
                  styles.phoneInput,
                  isMobileVerified && styles.inputDisabled,
                ]}
                value={mobileDigits}
                onChangeText={(t) => setMobileDigits(t.replace(/\D/g, "").slice(0, 10))}
                keyboardType="number-pad"
                maxLength={10}
                editable={!isMobileVerified && !busy}
                placeholder="98765 43210"
                placeholderTextColor={COLORS.textLight}
              />
              {!isMobileVerified ? (
                <TouchableOpacity
                  style={[
                    styles.sendOtpBtn,
                    (cleanMobile.length !== 10 || cooldown > 0 || busy) && styles.btnDisabled,
                  ]}
                  onPress={handleSendOtp}
                  disabled={cleanMobile.length !== 10 || cooldown > 0 || busy}
                >
                  {busy && !otpSent ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.sendOtpBtnText}>
                      {cooldown > 0 ? `${cooldown}s` : otpSent ? "Resend" : "Send OTP"}
                    </Text>
                  )}
                </TouchableOpacity>
              ) : (
                <View style={styles.verifiedBadge}>
                  <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
                  <Text style={styles.verifiedText}>Verified</Text>
                </View>
              )}
            </View>

            {/* Inline OTP Section directly below mobile number */}
            {otpSent && !isMobileVerified && (
              <View style={styles.inlineOtpCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.inlineOtpLabel}>Enter 6-Digit OTP Code *</Text>
                  {cooldown > 0 && (
                    <Text style={styles.cooldownText}>Resend in {cooldown}s</Text>
                  )}
                </View>
                <View style={styles.otpInputRow}>
                  <TextInput
                    style={[styles.input, styles.otpInput]}
                    value={otp}
                    onChangeText={(t) => setOtp(t.replace(/\D/g, "").slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    placeholder="• • • • • •"
                    placeholderTextColor={COLORS.textLight}
                  />
                  <TouchableOpacity
                    style={[
                      styles.verifyOtpBtn,
                      (otp.length !== 6 || verifyingOtp) && styles.btnDisabled,
                    ]}
                    onPress={handleVerifyOtp}
                    disabled={otp.length !== 6 || verifyingOtp}
                  >
                    {verifyingOtp ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.verifyOtpBtnText}>Verify OTP</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Profile Fields (Displayed after Mobile OTP Verification) */}
            {isMobileVerified && (
              <View style={styles.verifiedSection}>
                <Text style={styles.label}>Full Name *</Text>
                <TextInput
                  style={styles.input}
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Aarav Patel"
                  placeholderTextColor={COLORS.textLight}
                />

                <Text style={styles.label}>Email Address (Optional)</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="aarav@example.com"
                  placeholderTextColor={COLORS.textLight}
                />

                {/* Strong Password Input with 5 Requirements & (i) Modal */}
                <PasswordInputWithRules
                  label="Create Strong Password *"
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Enter strong password"
                />

                {/* Confirm Password Field */}
                <Text style={styles.label}>Confirm Password *</Text>
                <View style={styles.passwordWrapper}>
                  <TextInput
                    style={[styles.input, styles.passwordInput]}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showConfirmPassword}
                    placeholder="Re-enter your password"
                    placeholderTextColor={COLORS.textLight}
                  />
                  <TouchableOpacity
                    onPress={() => setShowConfirmPassword((p) => !p)}
                    style={styles.eyeBtn}
                  >
                    <Ionicons
                      name={showConfirmPassword ? "eye-off-outline" : "eye-outline"}
                      size={20}
                      color={COLORS.textMuted}
                    />
                  </TouchableOpacity>
                </View>
                {confirmPassword.length > 0 && confirmPassword !== password && (
                  <Text style={styles.mismatchText}>Passwords do not match</Text>
                )}

                <TouchableOpacity
                  style={[
                    styles.primaryBtn,
                    (!passwordRules.isValid || password !== confirmPassword || busy) &&
                      styles.btnDisabled,
                  ]}
                  onPress={handleRegister}
                  disabled={!passwordRules.isValid || password !== confirmPassword || busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Complete Registration</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.footerRow}>
              <Text style={styles.footerMuted}>Already have an account? </Text>
              <Link href="/(auth)/login" style={styles.footerLink}>
                Sign In
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.ivory },
  scroll: { padding: 20, justifyContent: "center", minHeight: "100%" },
  brandHeader: { alignItems: "center", marginBottom: 20 },
  brandLogo: { width: 68, height: 68, borderRadius: 18, marginBottom: 10 },
  brandName: { fontSize: 24, fontWeight: "800", color: COLORS.text, letterSpacing: -0.5 },
  brandSub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEE2E2",
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  errorText: { color: COLORS.danger, fontSize: 12, fontWeight: "600", flex: 1 },
  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#E8F5E9",
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  infoText: { color: COLORS.brand, fontSize: 12, fontWeight: "600" },
  devOtpText: { color: COLORS.brandDark, fontSize: 11, fontWeight: "700", marginTop: 2, fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" },
  label: { fontSize: 12, fontWeight: "700", color: COLORS.text, marginBottom: 6, marginTop: 10 },
  phoneInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  countryCodeBadge: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.ivory,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: "center",
    alignItems: "center",
  },
  countryCodeText: { fontSize: 13, fontWeight: "700", color: COLORS.text },
  phoneInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.text,
    backgroundColor: COLORS.ivory,
  },
  inputDisabled: {
    backgroundColor: "#F1F5F9",
    color: COLORS.textMuted,
  },
  sendOtpBtn: {
    backgroundColor: COLORS.brand,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  sendOtpBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#E8F5E9",
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 12,
  },
  verifiedText: { color: COLORS.success, fontSize: 12, fontWeight: "700" },
  inlineOtpCard: {
    marginTop: 12,
    padding: 12,
    backgroundColor: "#F0FDF4",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  inlineOtpLabel: { fontSize: 11, fontWeight: "700", color: COLORS.brandDark },
  cooldownText: { fontSize: 11, fontWeight: "600", color: COLORS.textMuted },
  otpInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.text,
    backgroundColor: COLORS.ivory,
  },
  otpInput: {
    flex: 1,
    textAlign: "center",
    letterSpacing: 8,
    fontSize: 18,
    fontWeight: "700",
    backgroundColor: "#fff",
  },
  verifyOtpBtn: {
    backgroundColor: COLORS.brandDark,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  verifyOtpBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  verifiedSection: { marginTop: 4 },
  passwordWrapper: { position: "relative" },
  passwordInput: { paddingRight: 44 },
  eyeBtn: {
    position: "absolute",
    right: 12,
    top: 12,
    padding: 2,
  },
  mismatchText: { color: COLORS.danger, fontSize: 11, fontWeight: "600", marginTop: 4 },
  primaryBtn: {
    backgroundColor: COLORS.brand,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 18,
  },
  btnDisabled: { opacity: 0.5 },
  primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  footerRow: { flexDirection: "row", justifyContent: "center", marginTop: 18 },
  footerMuted: { color: COLORS.textMuted, fontSize: 13 },
  footerLink: { color: COLORS.brand, fontWeight: "700", fontSize: 13 },
});
