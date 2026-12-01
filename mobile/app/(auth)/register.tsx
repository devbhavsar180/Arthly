import React, { useEffect, useMemo, useState } from "react";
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
import { Link, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import {
  PasswordInputWithRules,
  evaluatePassword,
} from "@/components/PasswordStrengthChecklist";

export default function RegisterScreen() {
  const router = useRouter();
  const { colors, logoSource } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // 1. Full Name
  const [fullName, setFullName] = useState("");

  // 2. Mobile Number & 3. Local/Demo OTP Verification
  const [mobileDigits, setMobileDigits] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const [isMobileVerified, setIsMobileVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verifySuccessMsg, setVerifySuccessMsg] = useState("");

  // 4. Email Address
  const [email, setEmail] = useState("");

  // 5. Password
  const [password, setPassword] = useState("");

  // Status & Feedback
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [regSuccess, setRegSuccess] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (expiresIn <= 0) return;
    const t = setTimeout(() => setExpiresIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [expiresIn]);

  const cleanMobile = mobileDigits.replace(/\D/g, "");
  const formattedMobile = `+91${cleanMobile}`;

  // Automatically reset OTP verification when mobile number changes
  const handleMobileChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 10);
    if (digits !== mobileDigits) {
      setMobileDigits(digits);
      setIsMobileVerified(false);
      setVerificationToken(null);
      setVerifySuccessMsg("");
      setOtpSent(false);
      setDemoOtp(null);
      setOtp("");
      setCooldown(0);
      setExpiresIn(0);
      setError("");
    }
  };

  // Get OTP / Resend OTP (Local/Demo 4-digit OTP)
  const handleGetOtp = async () => {
    setError("");
    setVerifySuccessMsg("");
    if (cleanMobile.length !== 10) {
      setError("Please enter a valid 10-digit Indian mobile number.");
      return;
    }
    setSendingOtp(true);
    try {
      const res = await mobileApi.sendOtp({
        mobile_number: formattedMobile,
        purpose: "REGISTER",
      });
      setOtpSent(true);
      setOtp("");
      setIsMobileVerified(false);
      setVerificationToken(null);
      setDemoOtp(res.demo_otp || res.dev_otp || null);
      setCooldown(res.cooldown_seconds || 15);
      setExpiresIn(res.expires_in_seconds || 300);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not generate Local/Demo OTP.");
    } finally {
      setSendingOtp(false);
    }
  };

  // Verify 4-digit OTP
  const handleVerifyOtp = async () => {
    setError("");
    setVerifySuccessMsg("");
    if (otp.trim().length !== 4) {
      setError("Please enter the 4-digit OTP code.");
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
      setVerifySuccessMsg("Mobile Number Verified Successfully!");
    } catch (err) {
      setIsMobileVerified(false);
      setVerificationToken(null);
      setError(err instanceof ApiError ? err.message : "Invalid or expired OTP code.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  // Create Account -> Show success message & Redirect to Login Screen
  const handleCreateAccount = async () => {
    setError("");
    if (fullName.trim().length < 2) {
      setError("Please enter your full name (minimum 2 characters).");
      return;
    }
    if (!isMobileVerified || !verificationToken) {
      setError("Please verify your mobile number using OTP first.");
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    const rules = evaluatePassword(password);
    if (!rules.isValid) {
      setError("Password must meet all 5 security requirements.");
      return;
    }

    setBusy(true);
    try {
      await mobileApi.registerWithOtp({
        full_name: fullName.trim(),
        mobile_number: formattedMobile,
        email: trimmedEmail,
        password,
        verification_token: verificationToken,
      });

      setRegSuccess("Congratulations! Your account has been registered successfully.");
      setTimeout(() => {
        router.replace({
          pathname: "/(auth)/login",
          params: { registered: "1" },
        });
      }, 1500);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed.");
    } finally {
      setBusy(false);
    }
  };

  const passwordRules = evaluatePassword(password);
  const canCreateAccount =
    !busy &&
    !regSuccess &&
    fullName.trim().length >= 2 &&
    isMobileVerified &&
    Boolean(verificationToken) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    passwordRules.isValid;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brandHeader}>
            <Image source={logoSource} style={styles.brandLogo} resizeMode="contain" />
            <Text style={styles.brandName}>Create Arthly Account</Text>
            <Text style={styles.brandSub}>Personal finance, budgets & smart expense tracking</Text>
          </View>

          <View style={styles.card}>
            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {regSuccess ? (
              <View style={styles.successBox}>
                <Ionicons name="checkmark-circle" size={18} color={colors.success} style={{ marginRight: 8 }} />
                <Text style={styles.successText}>{regSuccess}</Text>
              </View>
            ) : null}

            {/* 1. Full Name */}
            <Text style={styles.label}>Full Name *</Text>
            <TextInput
              style={styles.input}
              value={fullName}
              onChangeText={setFullName}
              placeholder="Enter Full Name"
              placeholderTextColor={colors.textLight}
            />

            {/* 2. Mobile Number */}
            <Text style={styles.label}>Mobile Number *</Text>
            <View style={styles.phoneInputRow}>
              <View style={styles.countryCodeBadge}>
                <Text style={styles.countryCodeText}>+91</Text>
              </View>
              <TextInput
                style={styles.phoneInput}
                value={mobileDigits}
                onChangeText={handleMobileChange}
                keyboardType="number-pad"
                maxLength={10}
                placeholder="Enter Mobile Number"
                placeholderTextColor={colors.textLight}
              />
            </View>

            {/* Get OTP / Resend OTP Button directly below Mobile Number */}
            <View style={styles.getOtpRow}>
              <TouchableOpacity
                style={[
                  styles.getOtpBtn,
                  (cleanMobile.length !== 10 || cooldown > 0 || sendingOtp) && styles.btnDisabled,
                ]}
                onPress={handleGetOtp}
                disabled={cleanMobile.length !== 10 || cooldown > 0 || sendingOtp}
              >
                {sendingOtp ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.getOtpBtnText}>
                    {cooldown > 0
                      ? `Resend OTP (${cooldown}s)`
                      : otpSent
                      ? "Resend OTP"
                      : "Get OTP"}
                  </Text>
                )}
              </TouchableOpacity>
              {otpSent && expiresIn > 0 && !isMobileVerified ? (
                <Text style={styles.expiryText}>Expires in {formatTimer(expiresIn)}</Text>
              ) : null}
            </View>

            {/* 3. OTP Verification Section (EXACTLY BELOW Mobile Number) */}
            {(otpSent || isMobileVerified) && (
              <View style={styles.inlineOtpCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.inlineOtpLabel}>OTP Verification</Text>
                  <View style={styles.demoTag}>
                    <Ionicons name="information-circle-outline" size={12} color={colors.indigo} />
                    <Text style={styles.demoTagText}>Local / Demo OTP</Text>
                  </View>
                </View>

                {demoOtp && !isMobileVerified ? (
                  <View style={styles.demoOtpBanner}>
                    <View>
                      <Text style={styles.demoOtpCaption}>Local/Demo OTP (no SMS sent):</Text>
                      <Text style={styles.demoOtpCode}>{demoOtp}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.fillOtpBtn}
                      onPress={() => setOtp(demoOtp)}
                    >
                      <Text style={styles.fillOtpBtnText}>Tap to Fill</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {!isMobileVerified ? (
                  <View style={styles.otpInputRow}>
                    <TextInput
                      style={[styles.input, styles.otpInput]}
                      value={otp}
                      onChangeText={(t) => setOtp(t.replace(/\D/g, "").slice(0, 4))}
                      keyboardType="number-pad"
                      maxLength={4}
                      placeholder="Enter 4-Digit OTP"
                      placeholderTextColor={colors.textLight}
                    />
                    <TouchableOpacity
                      style={[
                        styles.verifyOtpBtn,
                        (otp.length !== 4 || verifyingOtp) && styles.btnDisabled,
                      ]}
                      onPress={handleVerifyOtp}
                      disabled={otp.length !== 4 || verifyingOtp}
                    >
                      {verifyingOtp ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Text style={styles.verifyOtpBtnText}>Verify</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.verifiedBanner}>
                    <Ionicons name="checkmark-circle" size={18} color={colors.success} />
                    <Text style={styles.verifiedBannerText}>
                      {verifySuccessMsg || "Mobile Number Verified Successfully!"}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* 4. Email Address */}
            <Text style={styles.label}>Email Address *</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Enter Email Address"
              placeholderTextColor={colors.textLight}
            />

            {/* 5. Password (with (i) icon, dynamic checklist, and show/hide toggle) */}
            <View style={{ marginTop: 10 }}>
              <PasswordInputWithRules
                label="Password *"
                value={password}
                onChangeText={setPassword}
                placeholder="Enter Password"
                colors={colors}
              />
            </View>

            {/* Create Account Button */}
            <TouchableOpacity
              style={[styles.primaryBtn, !canCreateAccount && styles.btnDisabled]}
              onPress={handleCreateAccount}
              disabled={!canCreateAccount}
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>Create Account</Text>
              )}
            </TouchableOpacity>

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

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { padding: 20, justifyContent: "center", minHeight: "100%" },
    brandHeader: { alignItems: "center", marginBottom: 18 },
    brandLogo: { width: 68, height: 68, borderRadius: 18, marginBottom: 10 },
    brandName: { fontSize: 22, fontWeight: "800", color: colors.text, letterSpacing: -0.4 },
    brandSub: { fontSize: 12, color: colors.textMuted, marginTop: 4, textAlign: "center" },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 24,
      padding: 20,
      borderWidth: 1,
      borderColor: colors.border,
    },
    errorBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: colors.roseSoft,
      borderRadius: 12,
      padding: 10,
      marginBottom: 12,
    },
    errorText: { color: colors.danger, fontSize: 12, fontWeight: "600", flex: 1 },
    successBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: colors.sageSoft,
      borderRadius: 12,
      padding: 12,
      marginBottom: 12,
    },
    successText: { color: colors.success, fontSize: 12, fontWeight: "700", flex: 1 },
    label: { fontSize: 12, fontWeight: "700", color: colors.text, marginBottom: 6, marginTop: 10 },
    phoneInputRow: { flexDirection: "row", alignItems: "center" },
    countryCodeBadge: {
      paddingHorizontal: 13,
      paddingVertical: 12,
      borderTopLeftRadius: 12,
      borderBottomLeftRadius: 12,
      backgroundColor: colors.surfaceAlt,
      borderWidth: 1,
      borderRightWidth: 0,
      borderColor: colors.border,
      justifyContent: "center",
      alignItems: "center",
    },
    countryCodeText: { fontSize: 13, fontWeight: "700", color: colors.text },
    phoneInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: colors.border,
      borderTopRightRadius: 12,
      borderBottomRightRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontSize: 14,
      color: colors.text,
      backgroundColor: colors.ivory,
    },
    getOtpRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 8,
    },
    getOtpBtn: {
      backgroundColor: colors.brand,
      borderRadius: 12,
      paddingHorizontal: 16,
      paddingVertical: 10,
      alignItems: "center",
    },
    getOtpBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
    expiryText: { fontSize: 11, color: colors.textMuted, fontWeight: "600" },
    inlineOtpCard: {
      marginTop: 10,
      padding: 12,
      backgroundColor: colors.ivory,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 8,
    },
    inlineOtpLabel: { fontSize: 12, fontWeight: "700", color: colors.text },
    demoTag: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: colors.indigoSoft,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 99,
    },
    demoTagText: { fontSize: 10, fontWeight: "700", color: colors.indigo },
    demoOtpBanner: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: colors.brandSoft,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
    },
    demoOtpCaption: { fontSize: 10, color: colors.textMuted, fontWeight: "600" },
    demoOtpCode: {
      fontSize: 18,
      fontWeight: "800",
      color: colors.brandDark,
      letterSpacing: 4,
      marginTop: 2,
    },
    fillOtpBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
    },
    fillOtpBtnText: { fontSize: 11, fontWeight: "700", color: colors.brand },
    otpInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontSize: 14,
      color: colors.text,
      backgroundColor: colors.ivory,
    },
    otpInput: {
      flex: 1,
      textAlign: "center",
      letterSpacing: 6,
      fontSize: 16,
      fontWeight: "700",
      backgroundColor: colors.surface,
    },
    verifyOtpBtn: {
      backgroundColor: colors.sage,
      borderRadius: 12,
      paddingHorizontal: 18,
      paddingVertical: 12,
      justifyContent: "center",
      alignItems: "center",
    },
    verifyOtpBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
    verifiedBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.sageSoft,
      padding: 10,
      borderRadius: 10,
    },
    verifiedBannerText: { color: colors.success, fontSize: 12, fontWeight: "700", flex: 1 },
    primaryBtn: {
      backgroundColor: colors.brand,
      borderRadius: 14,
      paddingVertical: 13,
      alignItems: "center",
      marginTop: 14,
    },
    btnDisabled: { opacity: 0.5 },
    primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    footerRow: { flexDirection: "row", justifyContent: "center", marginTop: 18 },
    footerMuted: { color: colors.textMuted, fontSize: 13 },
    footerLink: { color: colors.brand, fontWeight: "700", fontSize: 13 },
  });
