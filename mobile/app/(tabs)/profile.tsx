import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { BrandFooter } from "@/components/BrandFooter";
import { ApiError, getApiBaseUrl, mobileApi, setApiBaseUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  applyDownloadedUpdateNow,
  checkAndDownloadUpdateSafely,
  getUpdateInfo,
  OtaUpdateStatus,
} from "@/lib/updates";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { Category } from "@/types";

const CURRENCIES = [
  { code: "INR", symbol: "₹", label: "Indian Rupee (₹)" },
  { code: "USD", symbol: "$", label: "US Dollar ($)" },
  { code: "EUR", symbol: "€", label: "Euro (€)" },
  { code: "GBP", symbol: "£", label: "British Pound (£)" },
];

const VOICE_LANGUAGES: { code: "gu" | "en" | "hi" | "auto"; label: string }[] = [
  { code: "gu", label: "Gujarati" },
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "auto", label: "Auto" },
];

export default function ProfileScreen() {
  const { user, logout, refreshUser } = useAuth();
  const { theme, setTheme, colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const isOwner = (user?.email || "").trim().toLowerCase() === "dev@gmail.com";

  const [fullName, setFullName] = useState(user?.full_name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [voiceLang, setVoiceLang] = useState<"gu" | "en" | "hi" | "auto">(
    user?.settings?.preferred_voice_language || "en"
  );
  const [serverUrl, setServerUrl] = useState("");
  const [otaInfo, setOtaInfo] = useState<OtaUpdateStatus>(() => getUpdateInfo());
  const [checkingOta, setCheckingOta] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [newCatName, setNewCatName] = useState("");

  // Mobile OTP Verification state (4-digit Local/Demo OTP)
  const [mobileNum, setMobileNum] = useState(user?.mobile_number || "");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    getApiBaseUrl().then(setServerUrl).catch(() => {});
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useFocusEffect(
    useCallback(() => {
      mobileApi.listCategories().then(setCategories).catch(() => {});
    }, [])
  );

  const handleSaveProfile = async () => {
    try {
      await mobileApi.updateProfile({ full_name: fullName.trim(), email: email.trim() });
      await refreshUser();
      Alert.alert("Saved", "Profile updated.");
    } catch (err) {
      Alert.alert("Error", err instanceof ApiError ? err.message : "Could not update profile.");
    }
  };

  const handleSendVerifyOtp = async () => {
    if (!mobileNum.trim()) {
      Alert.alert("Required", "Enter your mobile number.");
      return;
    }
    try {
      const res = await mobileApi.sendOtp({
        mobile_number: mobileNum.trim(),
        purpose: "VERIFY_MOBILE",
      });
      setOtpSent(true);
      setCooldown(res.cooldown_seconds || 15);
      setDevOtp(res.demo_otp || res.dev_otp || null);
      Alert.alert("Local OTP Ready", `4-digit Local/Demo OTP generated for ${res.mobile_number}.`);
    } catch (err) {
      Alert.alert("Error", err instanceof ApiError ? err.message : "Could not generate OTP.");
    }
  };

  const handleVerifyMobile = async () => {
    if (otp.trim().length !== 4) {
      Alert.alert("Invalid OTP", "Enter the 4-digit OTP code.");
      return;
    }
    try {
      await mobileApi.verifyMobile({ mobile_number: mobileNum.trim(), otp: otp.trim() });
      await refreshUser();
      setOtpSent(false);
      setOtp("");
      setDevOtp(null);
      Alert.alert("Verified", "Mobile Number Verified Successfully!");
    } catch (err) {
      Alert.alert("Invalid OTP", err instanceof ApiError ? err.message : "Verification failed.");
    }
  };

  const exportBackup = async () => {
    try {
      await mobileApi.exportBackup();
    } catch (err) {
      Alert.alert("Error", err instanceof ApiError ? err.message : "Backup export failed.");
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Account Header */}
        <View style={styles.headerCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(user?.full_name?.[0] || "A").toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{user?.full_name}</Text>
            <Text style={styles.email}>{user?.email}</Text>
            <Text style={styles.badgeLine}>
              {user?.mobile_verified
                ? `Verified Mobile: ${user.mobile_number}`
                : "Mobile Not Verified"}
              {user?.role === "ADMIN" ? " · ADMIN" : ""}
            </Text>
          </View>
        </View>

        {/* Theme Appearance (Dark Theme Default) */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Theme & Appearance</Text>
          <Text style={styles.subMuted}>
            Switch between Dark Theme (default) and Light Theme with themed logo.
          </Text>
          <View style={styles.chipRow}>
            <TouchableOpacity
              style={[styles.chip, theme === "dark" && styles.chipActive]}
              onPress={() => setTheme("dark")}
            >
              <Text style={[styles.chipText, theme === "dark" && styles.chipTextActive]}>
                Dark Theme
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.chip, theme === "light" && styles.chipActive]}
              onPress={() => setTheme("light")}
            >
              <Text style={[styles.chipText, theme === "light" && styles.chipTextActive]}>
                Light Theme
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* App Updates (EAS OTA) */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>App Updates (OTA)</Text>
          <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: 6 }}>
            Channel: {otaInfo.channel} · Runtime: {otaInfo.runtimeVersion}
          </Text>
          <Text style={{ fontSize: 12, color: colors.text, marginBottom: 10 }}>
            {otaInfo.message}
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TouchableOpacity
              style={[styles.chip, { flex: 1, alignItems: "center" }]}
              disabled={checkingOta}
              onPress={async () => {
                setCheckingOta(true);
                const res = await checkAndDownloadUpdateSafely();
                setOtaInfo(res);
                setCheckingOta(false);
              }}
            >
              <Text style={styles.chipText}>
                {checkingOta ? "Checking..." : "Check for Update"}
              </Text>
            </TouchableOpacity>
            {otaInfo.status === "ready" && (
              <TouchableOpacity
                style={[styles.chip, styles.chipActive, { flex: 1, alignItems: "center" }]}
                onPress={() => applyDownloadedUpdateNow()}
              >
                <Text style={styles.chipTextActive}>Restart to Apply</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Arthly Shortcuts */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Arthly Features</Text>
          <ShortcutRow
            icon="speedometer-outline"
            label="Monthly Budgets & Limits"
            onPress={() => router.push("/budgets")}
            colors={colors}
            styles={styles}
          />
          <ShortcutRow
            icon="notifications-outline"
            label="Notifications & Smart Alerts"
            onPress={() => router.push("/notifications")}
            colors={colors}
            styles={styles}
          />
          <ShortcutRow
            icon="scan-outline"
            label="Scan Payment Screenshot"
            onPress={() => router.push("/screenshot-import")}
            colors={colors}
            styles={styles}
          />
          <ShortcutRow
            icon="bar-chart-outline"
            label="Analytics & PDF/Excel Reports"
            onPress={() => router.push("/(tabs)/reports")}
            colors={colors}
            styles={styles}
          />
          <ShortcutRow
            icon="checkmark-done-outline"
            label="Bank Statement Verification"
            onPress={() => router.push("/reconciliation")}
            colors={colors}
            styles={styles}
          />
          {user?.role === "ADMIN" && (
            <ShortcutRow
              icon="shield-checkmark-outline"
              label="Admin Control Panel"
              onPress={() => router.push("/admin")}
              colors={colors}
              styles={styles}
            />
          )}
        </View>

        {/* Mobile OTP Verification Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Mobile Number & OTP Security</Text>
          <TextInput
            style={styles.input}
            value={mobileNum}
            onChangeText={setMobileNum}
            keyboardType="phone-pad"
            placeholder="+91 9876543210"
            placeholderTextColor={colors.textLight}
          />
          <TouchableOpacity
            style={styles.secondaryBtn}
            disabled={cooldown > 0}
            onPress={handleSendVerifyOtp}
          >
            <Text style={styles.secondaryBtnText}>
              {cooldown > 0 ? `Resend OTP in ${cooldown}s` : "Get Verification OTP"}
            </Text>
          </TouchableOpacity>

          {otpSent && (
            <>
              {devOtp ? (
                <Text style={styles.devOtp}>Local/Demo OTP (no SMS sent): {devOtp}</Text>
              ) : null}
              <TextInput
                style={styles.input}
                value={otp}
                onChangeText={(t) => setOtp(t.replace(/\D/g, "").slice(0, 4))}
                keyboardType="number-pad"
                maxLength={4}
                placeholder="Enter 4-digit OTP"
                placeholderTextColor={colors.textLight}
              />
              <TouchableOpacity style={styles.primaryBtn} onPress={handleVerifyMobile}>
                <Text style={styles.primaryBtnText}>Verify Mobile Number</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* Voice Language */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Voice Recognition Language</Text>
          <View style={styles.chipRow}>
            {VOICE_LANGUAGES.map((l) => (
              <TouchableOpacity
                key={l.code}
                style={[styles.chip, voiceLang === l.code && styles.chipActive]}
                onPress={async () => {
                  setVoiceLang(l.code);
                  await mobileApi.updateVoiceLanguage(l.code);
                  await refreshUser();
                }}
              >
                <Text style={[styles.chipText, voiceLang === l.code && styles.chipTextActive]}>
                  {l.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Currency */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Default Currency</Text>
          <View style={styles.chipRow}>
            {CURRENCIES.map((c) => {
              const active = user?.settings?.currency_code === c.code;
              return (
                <TouchableOpacity
                  key={c.code}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={async () => {
                    await mobileApi.updateCurrency({
                      currency_code: c.code,
                      currency_symbol: c.symbol,
                    });
                    await refreshUser();
                  }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {c.code} ({c.symbol})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Profile Edit */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Account Details</Text>
          <TextInput
            style={styles.input}
            value={fullName}
            onChangeText={setFullName}
            placeholderTextColor={colors.textLight}
          />
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            placeholderTextColor={colors.textLight}
          />
          <TouchableOpacity style={styles.primaryBtn} onPress={handleSaveProfile}>
            <Text style={styles.primaryBtnText}>Save Profile</Text>
          </TouchableOpacity>
        </View>

        {/* Categories */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Custom Expense Category</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="e.g. Fuel, Subscriptions"
              placeholderTextColor={colors.textLight}
              value={newCatName}
              onChangeText={setNewCatName}
            />
            <TouchableOpacity
              style={styles.primarySmall}
              onPress={async () => {
                if (!newCatName.trim()) return;
                await mobileApi.createCategory({
                  name: newCatName.trim(),
                  type: "EXPENSE",
                  color: "#2563EB",
                });
                setNewCatName("");
                const updated = await mobileApi.listCategories();
                setCategories(updated);
              }}
            >
              <Text style={styles.primaryBtnText}>Add</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.subMuted}>{categories.length} categories configured</Text>
        </View>

        {/* Server URL & Backup — visible ONLY to dev@gmail.com */}
        {isOwner && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Server & Backup</Text>
            <TextInput
              style={styles.input}
              value={serverUrl}
              onChangeText={setServerUrl}
              autoCapitalize="none"
              placeholderTextColor={colors.textLight}
            />
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={async () => {
                const updated = await setApiBaseUrl(serverUrl);
                setServerUrl(updated);
                Alert.alert("Updated", `API Server: ${updated}`);
              }}
            >
              <Text style={styles.secondaryBtnText}>Update Server URL</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: colors.sage }]}
              onPress={exportBackup}
            >
              <Text style={styles.primaryBtnText}>Export JSON Backup</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
          <Ionicons name="log-out-outline" size={18} color={colors.rose} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>

        <BrandFooter />
      </ScrollView>
    </SafeAreaView>
  );
}

function ShortcutRow({
  icon,
  label,
  onPress,
  colors,
  styles,
}: {
  icon: any;
  label: string;
  onPress: () => void;
  colors: AppThemeColors;
  styles: any;
}) {
  return (
    <TouchableOpacity style={styles.shortcutRow} onPress={onPress}>
      <View style={styles.shortcutIcon}>
        <Ionicons name={icon} size={18} color={colors.brand} />
      </View>
      <Text style={styles.shortcutLabel}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.textLight} />
    </TouchableOpacity>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { padding: 16, paddingBottom: 104, gap: 12 },
    headerCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      backgroundColor: colors.surface,
      borderRadius: 18,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    avatar: {
      width: 50,
      height: 50,
      borderRadius: 16,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: { color: "#fff", fontSize: 20, fontWeight: "800" },
    name: { fontSize: 17, fontWeight: "800", color: colors.text },
    email: { fontSize: 12, color: colors.textMuted },
    badgeLine: { fontSize: 11, fontWeight: "700", color: colors.brand, marginTop: 3 },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,
    },
    cardTitle: { fontSize: 14, fontWeight: "800", color: colors.text },
    shortcutRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    shortcutIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
    },
    shortcutLabel: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.text },
    input: {
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: colors.text,
    },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 99,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    chipText: { fontSize: 12, fontWeight: "600", color: colors.text },
    chipTextActive: { color: "#fff", fontWeight: "700" },
    primaryBtn: {
      backgroundColor: colors.brand,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: "center",
    },
    primarySmall: {
      backgroundColor: colors.brand,
      borderRadius: 12,
      paddingHorizontal: 16,
      justifyContent: "center",
    },
    primaryBtnText: { color: "#fff", fontSize: 13, fontWeight: "700" },
    secondaryBtn: {
      backgroundColor: colors.brandSoft,
      borderRadius: 12,
      paddingVertical: 11,
      alignItems: "center",
    },
    secondaryBtnText: { color: colors.brand, fontSize: 13, fontWeight: "700" },
    devOtp: { fontSize: 12, fontWeight: "700", color: colors.amber },
    subMuted: { fontSize: 11, color: colors.textMuted },
    logoutBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: colors.roseSoft,
      borderRadius: 14,
      paddingVertical: 14,
    },
    logoutText: { color: colors.rose, fontSize: 14, fontWeight: "700" },
  });
