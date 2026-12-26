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
import { Link, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { BrandFooter } from "@/components/BrandFooter";
import { ApiError, getApiBaseUrl, setApiBaseUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

export default function LoginScreen() {
  const { login } = useAuth();
  const { colors, logoSource } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const params = useLocalSearchParams<{ registered?: string }>();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const [showServerBox, setShowServerBox] = useState(false);
  const [serverUrl, setServerUrl] = useState("");

  const trimmedIdent = identifier.trim();
  const isOwnerEmail = trimmedIdent.toLowerCase() === "dev@gmail.com";
  const isEmailMode = trimmedIdent.includes("@") || /[a-zA-Z]/.test(trimmedIdent);
  const isPhoneMode = trimmedIdent.length > 0 && !isEmailMode;

  useEffect(() => {
    getApiBaseUrl().then(setServerUrl).catch(() => {});
  }, []);

  useEffect(() => {
    if (params.registered === "1") {
      setInfo(
        "Congratulations! Your account has been registered successfully. Log in with your mobile number or email and password."
      );
    }
  }, [params.registered]);

  const handleSaveServerUrl = async () => {
    const updated = await setApiBaseUrl(serverUrl);
    setServerUrl(updated);
    setInfo(`Connected to server: ${updated}`);
    setShowServerBox(false);
  };

  const handleLogin = async () => {
    setError("");
    const trimmed = identifier.trim();
    if (!trimmed) {
      setError("Please enter your registered mobile number or email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    setBusy(true);
    try {
      await login(trimmed, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in.");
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
          <View style={styles.brandHeader}>
            <Image source={logoSource} style={styles.brandLogo} resizeMode="contain" />
            <Text style={styles.brandName}>Arthly</Text>
            <Text style={styles.brandSub}>Personal Finance & Smart Wealth Tracker</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Welcome back</Text>
            <Text style={styles.cardSubtitle}>Login with your registered Mobile Number or Email & Password</Text>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {info ? (
              <View style={styles.infoBox}>
                <Ionicons name="checkmark-circle" size={16} color={colors.success} style={{ marginRight: 6 }} />
                <Text style={styles.infoText}>{info}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>Mobile Number or Email</Text>
            <View style={{ position: "relative" }}>
              <TextInput
                style={[styles.input, { paddingRight: 64 }]}
                value={identifier}
                onChangeText={setIdentifier}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                placeholder="Enter Mobile Number or Email"
                placeholderTextColor={colors.textLight}
              />
              {isPhoneMode ? (
                <View
                  style={{
                    position: "absolute",
                    right: 10,
                    top: 11,
                    backgroundColor: colors.surfaceAlt,
                    borderRadius: 6,
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: "700", color: colors.text }}>+91</Text>
                </View>
              ) : trimmedIdent.includes("@") ? (
                <View
                  style={{
                    position: "absolute",
                    right: 10,
                    top: 11,
                    backgroundColor: colors.brandSoft,
                    borderRadius: 6,
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: "700", color: colors.brand }}>Email</Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.label}>Password</Text>
            <View style={{ position: "relative" }}>
              <TextInput
                style={[styles.input, { paddingRight: 44 }]}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                placeholder="Enter Password"
                placeholderTextColor={colors.textLight}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((p) => !p)}
                style={{ position: "absolute", right: 12, top: 12, padding: 2 }}
                accessibilityLabel={showPassword ? "Hide password" : "Show password"}
              >
                <Ionicons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={colors.textMuted}
                />
              </TouchableOpacity>
            </View>

            <Link href="/(auth)/forgot-password" style={styles.forgotLink}>
              Forgot Password?
            </Link>

            <TouchableOpacity style={styles.primaryBtn} onPress={handleLogin} disabled={busy}>
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>Login</Text>
              )}
            </TouchableOpacity>

            <View style={styles.footerRow}>
              <Text style={styles.footerMuted}>New to Arthly? </Text>
              <Link href="/(auth)/register" style={styles.footerLink}>
                Create New Account
              </Link>
            </View>
          </View>

          {isOwnerEmail && (
            <>
              <TouchableOpacity
                onPress={() => setShowServerBox((s) => !s)}
                style={styles.serverToggle}
              >
                <Ionicons name="server-outline" size={14} color={colors.textMuted} />
                <Text style={styles.serverToggleText}>
                  {showServerBox ? "Hide API Server Settings" : "API Server Settings"}
                </Text>
              </TouchableOpacity>

              {showServerBox && (
                <View style={styles.serverBox}>
                  <Text style={styles.label}>Backend API URL</Text>
                  <TextInput
                    style={styles.input}
                    value={serverUrl}
                    onChangeText={setServerUrl}
                    autoCapitalize="none"
                    placeholder="https://arthly-vqnn.onrender.com/api/v1"
                    placeholderTextColor={colors.textLight}
                  />
                  <TouchableOpacity style={styles.secondaryBtn} onPress={handleSaveServerUrl}>
                    <Text style={styles.secondaryBtnText}>Save API URL</Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}

          <BrandFooter compact />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { flexGrow: 1, padding: 20, justifyContent: "center" },
    brandHeader: { alignItems: "center", marginBottom: 22 },
    brandLogo: { width: 72, height: 72, borderRadius: 18, marginBottom: 10 },
    brandName: { fontSize: 26, fontWeight: "800", color: colors.text, letterSpacing: -0.5 },
    brandSub: { fontSize: 12, color: colors.textMuted, marginTop: 4, textAlign: "center" },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 24,
      padding: 20,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardTitle: { fontSize: 19, fontWeight: "800", color: colors.text },
    cardSubtitle: { fontSize: 12, color: colors.textMuted, marginTop: 2, marginBottom: 14 },
    errorBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: colors.roseSoft,
      borderRadius: 12,
      padding: 10,
      marginBottom: 12,
    },
    errorText: { color: colors.danger, fontSize: 12, fontWeight: "600", flex: 1 },
    infoBox: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: colors.sageSoft,
      borderRadius: 12,
      padding: 10,
      marginBottom: 12,
    },
    infoText: { color: colors.success, fontSize: 12, fontWeight: "600", flex: 1 },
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
    forgotLink: {
      color: colors.brand,
      fontSize: 12,
      fontWeight: "700",
      marginTop: 10,
      textAlign: "right",
    },
    primaryBtn: {
      backgroundColor: colors.brand,
      borderRadius: 14,
      paddingVertical: 13,
      alignItems: "center",
      marginTop: 16,
    },
    primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
    secondaryBtn: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: 12,
      paddingVertical: 11,
      alignItems: "center",
      marginTop: 10,
      borderWidth: 1,
      borderColor: colors.border,
    },
    secondaryBtnText: { color: colors.text, fontWeight: "700", fontSize: 13 },
    footerRow: { flexDirection: "row", justifyContent: "center", marginTop: 18 },
    footerMuted: { color: colors.textMuted, fontSize: 13 },
    footerLink: { color: colors.brand, fontWeight: "700", fontSize: 13 },
    serverToggle: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      marginTop: 16,
    },
    serverToggleText: { color: colors.textMuted, fontSize: 12 },
    serverBox: {
      marginTop: 10,
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
  });
