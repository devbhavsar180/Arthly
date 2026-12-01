import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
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
import { useRouter } from "expo-router";
import { ApiError, mobileApi } from "@/lib/api";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import {
  PasswordInputWithRules,
  evaluatePassword,
} from "@/components/PasswordStrengthChecklist";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [step, setStep] = useState<1 | 2>(1);
  const [mobileNumber, setMobileNumber] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleSendOtp = async () => {
    setError("");
    setSuccess("");
    if (!mobileNumber.trim()) {
      setError("Enter your registered mobile number.");
      return;
    }
    setBusy(true);
    try {
      const res = await mobileApi.sendOtp({
        mobile_number: mobileNumber.trim(),
        purpose: "FORGOT_PASSWORD",
      });
      setStep(2);
      setCooldown(res.cooldown_seconds || 15);
      setDevOtp(res.demo_otp || res.dev_otp || null);
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not generate recovery OTP.");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setError("");
    setSuccess("");
    if (otp.trim().length !== 4) {
      setError("Enter the 4-digit OTP.");
      return;
    }
    const rules = evaluatePassword(newPassword);
    if (!rules.isValid) {
      setError("Password does not meet all 5 security requirements.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await mobileApi.resetPasswordWithOtp({
        mobile_number: mobileNumber.trim(),
        otp: otp.trim(),
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setSuccess(res.message || "Password reset successful.");
      setTimeout(() => router.replace("/(auth)/login"), 1200);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reset password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.title}>Reset Password</Text>
            <Text style={styles.subtitle}>
              Verify your mobile number via 4-digit Local/Demo OTP to set a new password
            </Text>

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
            {success ? (
              <View style={styles.successBox}>
                <Text style={styles.successText}>{success}</Text>
              </View>
            ) : null}

            {step === 1 ? (
              <>
                <Text style={styles.label}>Registered Mobile Number</Text>
                <TextInput
                  style={styles.input}
                  value={mobileNumber}
                  onChangeText={setMobileNumber}
                  keyboardType="phone-pad"
                  placeholder="+91 9876543210"
                  placeholderTextColor={colors.textLight}
                />
                <TouchableOpacity style={styles.primaryBtn} onPress={handleSendOtp} disabled={busy}>
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Get Recovery OTP</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.label}>4-Digit Local/Demo OTP</Text>
                <TextInput
                  style={[styles.input, styles.otpInput]}
                  value={otp}
                  onChangeText={(t) => setOtp(t.replace(/\D/g, "").slice(0, 4))}
                  keyboardType="number-pad"
                  maxLength={4}
                  placeholder="• • • •"
                  placeholderTextColor={colors.textLight}
                />
                {devOtp ? <Text style={styles.devOtpText}>Local/Demo OTP: {devOtp}</Text> : null}

                <View style={{ marginTop: 10 }}>
                  <PasswordInputWithRules
                    label="New Password *"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    placeholder="Create new password"
                    colors={colors}
                  />
                </View>

                <Text style={styles.label}>Confirm New Password</Text>
                <TextInput
                  style={styles.input}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  placeholder="••••••••"
                  placeholderTextColor={colors.textLight}
                />

                <TouchableOpacity style={styles.primaryBtn} onPress={handleReset} disabled={busy}>
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verify OTP & Update Password</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  disabled={cooldown > 0 || busy}
                  onPress={handleSendOtp}
                  style={styles.backBtn}
                >
                  <Text style={styles.linkText}>
                    {cooldown > 0 ? `Resend OTP in ${cooldown}s` : "Resend OTP"}
                  </Text>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity onPress={() => router.replace("/(auth)/login")} style={styles.backBtn}>
              <Text style={styles.backMuted}>← Back to Sign In</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { flexGrow: 1, padding: 20, justifyContent: "center" },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 24,
      padding: 20,
      borderWidth: 1,
      borderColor: colors.border,
    },
    title: { fontSize: 20, fontWeight: "800", color: colors.text },
    subtitle: { fontSize: 12, color: colors.textMuted, marginTop: 4, marginBottom: 14 },
    errorBox: { backgroundColor: colors.roseSoft, borderRadius: 12, padding: 10, marginBottom: 12 },
    errorText: { color: colors.danger, fontSize: 12, fontWeight: "600" },
    successBox: { backgroundColor: colors.sageSoft, borderRadius: 12, padding: 10, marginBottom: 12 },
    successText: { color: colors.success, fontSize: 12, fontWeight: "600" },
    label: { fontSize: 12, fontWeight: "700", color: colors.text, marginBottom: 6, marginTop: 10 },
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
    otpInput: { textAlign: "center", letterSpacing: 8, fontSize: 18, fontWeight: "700" },
    devOtpText: { color: colors.brandDark, fontSize: 12, fontWeight: "700", marginTop: 6 },
    primaryBtn: {
      backgroundColor: colors.brand,
      borderRadius: 14,
      paddingVertical: 13,
      alignItems: "center",
      marginTop: 18,
    },
    primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
    backBtn: { marginTop: 14, alignItems: "center" },
    linkText: { color: colors.brand, fontWeight: "700", fontSize: 13 },
    backMuted: { color: colors.textMuted, fontSize: 13, fontWeight: "600" },
  });
