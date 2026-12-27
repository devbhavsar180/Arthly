import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency } from "@/lib/format";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

export default function PayTrackResultScreen() {
  const router = useRouter();
  const { currencySymbol, currencyCode } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const params = useLocalSearchParams<{
    upiTxId?: string;
    merchantName?: string;
    merchantUpiId?: string;
    amount?: string;
    paymentStatus?: string;
    verificationStatus?: string;
    paymentMethod?: string;
    txnRef?: string;
    categoryId?: string;
    categoryName?: string;
    confidence?: string;
  }>();

  const status = (params.paymentStatus || "UNKNOWN").toUpperCase();
  const verif = params.verificationStatus || "UNVERIFIED_CALLBACK";
  const amt = Number(params.amount || 0);
  const canSave = status !== "FAILED" && status !== "CANCELLED";

  const visual =
    status === "SUCCESS"
      ? { icon: "checkmark-circle" as const, color: colors.sage, title: "Payment Callback: Success" }
      : status === "FAILED"
      ? { icon: "close-circle" as const, color: colors.rose, title: "Payment Failed" }
      : status === "CANCELLED"
      ? { icon: "ban" as const, color: colors.amber, title: "Payment Cancelled" }
      : status === "PENDING"
      ? { icon: "hourglass" as const, color: colors.amber, title: "Payment Pending" }
      : { icon: "help-circle" as const, color: colors.brand, title: "Payment Status Unclear" };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.heroBox}>
          <Ionicons name={visual.icon} size={64} color={visual.color} />
          <Text style={styles.title}>{visual.title}</Text>
          <Text style={styles.amount}>
            {formatCurrency(amt, currencySymbol, currencyCode)}
          </Text>
          <Text style={styles.merchant}>{params.merchantName || "Merchant"}</Text>
          {params.merchantUpiId ? <Text style={styles.vpa}>{params.merchantUpiId}</Text> : null}
        </View>

        {/* Clear Callback vs Verification Status Card */}
        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.key}>App / Callback Status</Text>
            <Text style={[styles.val, { color: visual.color }]}>{status}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.key}>Independent Verification</Text>
            <Text style={styles.val}>
              {verif === "BANK_VERIFIED" ? "Bank Verified" : "Not Yet Verified"}
            </Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.key}>Payment App</Text>
            <Text style={styles.val}>{params.paymentMethod || "UPI"}</Text>
          </View>
          {params.txnRef ? (
            <View style={styles.row}>
              <Text style={styles.key}>Reference</Text>
              <Text style={styles.valMono}>{params.txnRef}</Text>
            </View>
          ) : null}
        </View>

        {verif !== "BANK_VERIFIED" && (
          <View style={styles.infoBox}>
            <Ionicons name="shield-outline" size={18} color={colors.amber} />
            <Text style={styles.infoText}>
              Android UPI app callbacks alone cannot independently prove bank settlement.
              You can confirm &amp; save now, import your Google Pay screenshot, or reconcile
              your bank statement later.
            </Text>
          </View>
        )}

        {canSave && (
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() =>
              router.replace({
                pathname: "/pay-track/categorize",
                params: {
                  upiTxId: params.upiTxId || "",
                  merchantName: params.merchantName || "Merchant",
                  merchantUpiId: params.merchantUpiId || "",
                  amount: params.amount || "",
                  categoryId: params.categoryId || "",
                  categoryName: params.categoryName || "Other",
                  confidence: params.confidence || "0",
                  paymentMethod: params.paymentMethod || "UPI",
                  txnRef: params.txnRef || "",
                  verificationStatus: verif,
                },
              })
            }
          >
            <Ionicons name="pricetags-outline" size={18} color="#fff" />
            <Text style={styles.primaryBtnText}>Categorize &amp; Save Expense</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={() => router.push("/screenshot-import")}
        >
          <Ionicons name="image-outline" size={18} color={colors.brand} />
          <Text style={styles.secondaryBtnText}>Import Payment Screenshot Instead</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.linkBtn}
          onPress={() => router.replace("/pay-track")}
        >
          <Text style={styles.linkText}>Back to Pay &amp; Track</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { flexGrow: 1, padding: 20, justifyContent: "center", gap: 14 },
    heroBox: { alignItems: "center", gap: 6, marginBottom: 4 },
    title: { fontSize: 19, fontWeight: "800", color: colors.text, textAlign: "center" },
    amount: { fontSize: 32, fontWeight: "800", color: colors.text },
    merchant: { fontSize: 15, fontWeight: "700", color: colors.textMuted },
    vpa: { fontSize: 12, color: colors.textLight },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 10,
    },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    key: { fontSize: 12, color: colors.textMuted, fontWeight: "600" },
    val: { fontSize: 12, color: colors.text, fontWeight: "800" },
    valMono: { fontSize: 11, color: colors.text, fontWeight: "700" },
    infoBox: {
      flexDirection: "row",
      gap: 8,
      alignItems: "flex-start",
      backgroundColor: colors.amberSoft,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.amber,
      padding: 12,
    },
    infoText: { flex: 1, fontSize: 11, color: colors.amber, lineHeight: 16, fontWeight: "600" },
    primaryBtn: {
      backgroundColor: colors.sage,
      borderRadius: 14,
      paddingVertical: 14,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    primaryBtnText: { color: "#fff", fontSize: 14, fontWeight: "800" },
    secondaryBtn: {
      backgroundColor: colors.brandSoft,
      borderRadius: 14,
      paddingVertical: 13,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    secondaryBtnText: { color: colors.brand, fontSize: 13, fontWeight: "700" },
    linkBtn: { alignItems: "center", paddingVertical: 8 },
    linkText: { fontSize: 13, fontWeight: "700", color: colors.textMuted },
  });
