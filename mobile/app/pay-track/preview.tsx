import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  KeyboardAvoidingView,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { payTrackApi } from "@/pay-track/api";
import { InstalledUpiApp } from "@/pay-track/types";

const { UpiIntentModule } = NativeModules;

export default function PayTrackPreviewScreen() {
  const router = useRouter();
  const { currencySymbol } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const params = useLocalSearchParams<{
    merchantName?: string;
    merchantUpiId?: string;
    merchantCode?: string;
    amount?: string;
    currency?: string;
    note?: string;
    qrType?: string;
    isPersonal?: string;
    warning?: string;
    suggestedCategoryId?: string;
    suggestedCategoryName?: string;
    categoryConfidence?: string;
    rawQr?: string;
  }>();

  const merchantName = params.merchantName || "Merchant";
  const merchantUpiId = params.merchantUpiId || "";
  const merchantCode = params.merchantCode || "";
  const isDynamic = params.qrType === "DYNAMIC" && Boolean(params.amount);

  const [amount, setAmount] = useState(params.amount || "");
  const [note, setNote] = useState(params.note || "");
  const [apps, setApps] = useState<InstalledUpiApp[]>([]);
  const [selectedPkg, setSelectedPkg] = useState<string>("");
  const [launching, setLaunching] = useState(false);
  const idemKeyRef = useRef(`pt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

  useEffect(() => {
    if (Platform.OS === "android" && UpiIntentModule?.getInstalledUpiApps) {
      UpiIntentModule.getInstalledUpiApps()
        .then((list: InstalledUpiApp[]) => {
          const sorted = [...(list || [])].sort((a, b) =>
            a.isGooglePay === b.isGooglePay ? 0 : a.isGooglePay ? -1 : 1
          );
          setApps(sorted);
          if (sorted.length > 0) {
            setSelectedPkg(sorted[0].packageName);
          }
        })
        .catch(() => {});
    }
  }, []);

  const selectedAppName =
    apps.find((a) => a.packageName === selectedPkg)?.appName || "UPI App";

  const handleContinuePayment = async (omitAmount = false) => {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      Alert.alert("Amount Required", "Please enter a valid positive payment amount.");
      return;
    }
    if (!merchantUpiId) {
      Alert.alert("Invalid QR", "Merchant UPI ID is missing.");
      return;
    }

    setLaunching(true);
    try {
      const prepared = await payTrackApi.prepareIntent({
        merchant_name: merchantName,
        merchant_upi_id: merchantUpiId,
        merchant_code: merchantCode || null,
        amount: amt,
        currency: params.currency || "INR",
        transaction_note: note.trim() || null,
        payment_method: selectedAppName,
        idempotency_key: idemKeyRef.current,
        raw_qr: params.rawQr || null,
      });

      const targetUri =
        omitAmount && prepared.upi_uri_no_amount
          ? prepared.upi_uri_no_amount
          : prepared.upi_uri;

      if (Platform.OS !== "android" || !UpiIntentModule?.launchUpiPayment) {
        Alert.alert(
          "Android Required",
          "UPI app launching works on installed Android builds. You can still import a payment screenshot."
        );
        setLaunching(false);
        return;
      }

      let callbackRes: {
        status?: string;
        rawResponse?: string;
        txnId?: string;
        txnRef?: string;
        approvalRefNo?: string;
        responseCode?: string;
      } = { status: "UNKNOWN" };

      try {
        callbackRes = await UpiIntentModule.launchUpiPayment(
          targetUri,
          selectedPkg || null
        );
      } catch (nativeErr: any) {
        callbackRes = { status: "UNKNOWN", rawResponse: nativeErr?.message || "" };
      }

      let finalStatus = callbackRes.status || "UNKNOWN";
      let finalVerif = "UNVERIFIED_CALLBACK";
      try {
        const updated = await payTrackApi.recordCallback({
          upi_transaction_id: prepared.upi_transaction_id,
          raw_response: callbackRes.rawResponse || null,
          status: callbackRes.status || "UNKNOWN",
          txn_id: callbackRes.txnId || null,
          txn_ref: callbackRes.txnRef || prepared.transaction_reference,
          approval_ref_no: callbackRes.approvalRefNo || null,
          response_code: callbackRes.responseCode || null,
          payment_method: selectedAppName,
        });
        finalStatus = updated.payment_status;
        finalVerif = updated.verification_status;
      } catch {
        // Keep moving safely to Result screen even if callback sync failed temporarily
      }

      router.replace({
        pathname: "/pay-track/result",
        params: {
          upiTxId: prepared.upi_transaction_id,
          merchantName,
          merchantUpiId,
          amount: String(amt),
          paymentStatus: finalStatus,
          verificationStatus: finalVerif,
          paymentMethod: selectedAppName,
          txnRef: callbackRes.txnRef || prepared.transaction_reference,
          categoryId: prepared.suggested_category_id || params.suggestedCategoryId || "",
          categoryName: prepared.suggested_category_name || params.suggestedCategoryName || "Other",
          confidence: String(prepared.category_confidence || params.categoryConfidence || 0),
        },
      });
    } catch (err: any) {
      Alert.alert("Could Not Prepare Payment", err?.message || "Please check your connection and retry.");
    } finally {
      setLaunching(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Payment Preview</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Merchant Card */}
          <View style={styles.merchantCard}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {merchantName.charAt(0).toUpperCase()}
              </Text>
            </View>
            <Text style={styles.merchantName}>{merchantName}</Text>
            <Text style={styles.vpa}>{merchantUpiId}</Text>
            <View style={styles.qrBadge}>
              <Text style={styles.qrBadgeText}>
                {isDynamic ? "DYNAMIC QR" : "STATIC QR"}
                {params.suggestedCategoryName ? ` · ${params.suggestedCategoryName}` : ""}
              </Text>
            </View>
          </View>

          {params.warning ? (
            <View style={styles.warnBox}>
              <Ionicons name="warning-outline" size={18} color={colors.amber} />
              <Text style={styles.warnText}>{params.warning}</Text>
            </View>
          ) : null}

          {/* Amount Input */}
          <View style={styles.card}>
            <Text style={styles.label}>Payment Amount ({currencySymbol})</Text>
            <View style={styles.amtRow}>
              <Text style={styles.currSym}>{currencySymbol}</Text>
              <TextInput
                style={styles.amtInput}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={colors.textLight}
              />
            </View>
            <Text style={styles.label}>Note (Optional)</Text>
            <TextInput
              style={styles.input}
              value={note}
              onChangeText={setNote}
              placeholder={`Payment to ${merchantName}`}
              placeholderTextColor={colors.textLight}
            />
          </View>

          {/* UPI App Picker */}
          <View style={styles.card}>
            <Text style={styles.label}>Select UPI App</Text>
            {apps.length === 0 ? (
              <Text style={styles.noAppsText}>
                Default system UPI chooser will open (Google Pay / PhonePe / Paytm).
              </Text>
            ) : (
              apps.map((app) => {
                const active = selectedPkg === app.packageName;
                return (
                  <TouchableOpacity
                    key={app.packageName}
                    style={[styles.appRow, active && styles.appRowActive]}
                    onPress={() => setSelectedPkg(app.packageName)}
                  >
                    <Ionicons
                      name={app.isGooglePay ? "logo-google" : "wallet-outline"}
                      size={20}
                      color={active ? colors.brand : colors.textMuted}
                    />
                    <Text style={[styles.appName, active && { color: colors.brand }]}>
                      {app.appName}
                      {app.isGooglePay ? " (Recommended)" : ""}
                    </Text>
                    <Ionicons
                      name={active ? "radio-button-on" : "radio-button-off"}
                      size={18}
                      color={active ? colors.brand : colors.textLight}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </View>

          <TouchableOpacity
            style={[styles.payBtn, launching && { opacity: 0.6 }]}
            disabled={launching}
            onPress={() => handleContinuePayment(false)}
          >
            {launching ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="shield-checkmark-outline" size={18} color="#fff" />
                <Text style={styles.payBtnText}>Continue to {selectedAppName}</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.altPayBtn, launching && { opacity: 0.6 }]}
            disabled={launching}
            onPress={() => handleContinuePayment(true)}
          >
            <Ionicons name="open-outline" size={16} color={colors.brand} />
            <Text style={styles.altPayBtnText}>
              Open {selectedAppName} (Enter Amount Inside App)
            </Text>
          </TouchableOpacity>

          <View style={styles.fallbackRow}>
            <TouchableOpacity
              style={styles.fallbackBtn}
              onPress={() => {
                if (merchantUpiId) {
                  try {
                    Clipboard.setString(merchantUpiId);
                  } catch {
                    // ignore
                  }
                  Alert.alert(
                    "UPI ID Copied",
                    `Copied "${merchantUpiId}". Pay directly in Google Pay, then share the receipt screenshot to Arthly!`
                  );
                }
              }}
            >
              <Ionicons name="copy-outline" size={15} color={colors.brand} />
              <Text style={styles.fallbackBtnText}>Copy UPI ID</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.fallbackBtn}
              onPress={() => router.push("/screenshot-import")}
            >
              <Ionicons name="image-outline" size={15} color={colors.brand} />
              <Text style={styles.fallbackBtnText}>Import Screenshot</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.securityNote}>
            You will complete PIN entry inside {selectedAppName}. Arthly never sees your PIN or bank password.
            {"\n"}Tip: If Google Pay shows &quot;UPI limit exceeded&quot; on small amounts, try PhonePe/Paytm or tap Copy UPI ID above and share the payment screenshot after paying.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    topBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    topTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
    scroll: { padding: 16, paddingBottom: 36, gap: 12 },
    merchantCard: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
      alignItems: "center",
      gap: 4,
    },
    avatar: {
      width: 56,
      height: 56,
      borderRadius: 18,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    avatarText: { color: "#fff", fontSize: 24, fontWeight: "800" },
    merchantName: { fontSize: 18, fontWeight: "800", color: colors.text, textAlign: "center" },
    vpa: { fontSize: 12, color: colors.textMuted },
    qrBadge: {
      marginTop: 6,
      backgroundColor: colors.brandSoft,
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: 99,
    },
    qrBadgeText: { fontSize: 10, fontWeight: "800", color: colors.brand },
    warnBox: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      backgroundColor: colors.amberSoft,
      borderWidth: 1,
      borderColor: colors.amber,
      borderRadius: 14,
      padding: 12,
    },
    warnText: { flex: 1, fontSize: 11, color: colors.amber, lineHeight: 16, fontWeight: "600" },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 8,
    },
    label: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
    amtRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    currSym: { fontSize: 28, fontWeight: "800", color: colors.brand },
    amtInput: { flex: 1, fontSize: 32, fontWeight: "800", color: colors.text, paddingVertical: 4 },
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
    noAppsText: { fontSize: 12, color: colors.textMuted },
    appRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.ivory,
    },
    appRowActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
    appName: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.text },
    payBtn: {
      backgroundColor: colors.brand,
      borderRadius: 16,
      paddingVertical: 15,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      marginTop: 4,
    },
    payBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },
    altPayBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 12,
      borderRadius: 14,
      backgroundColor: colors.brandSoft,
      borderWidth: 1,
      borderColor: colors.brand,
    },
    altPayBtnText: { fontSize: 13, fontWeight: "700", color: colors.brand },
    fallbackRow: { flexDirection: "row", gap: 8 },
    fallbackBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 11,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    fallbackBtnText: { fontSize: 12, fontWeight: "700", color: colors.brand },
    securityNote: { fontSize: 11, color: colors.textLight, textAlign: "center", lineHeight: 16 },
  });
