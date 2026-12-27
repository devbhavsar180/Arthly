import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency, formatDisplayDate } from "@/lib/format";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { payTrackApi } from "@/pay-track/api";
import { PayTrackSummaryResponse, UpiTransactionRecord } from "@/pay-track/types";

export default function PayTrackHomeScreen() {
  const router = useRouter();
  const { currencySymbol, currencyCode } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [summary, setSummary] = useState<PayTrackSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadSummary = useCallback(async () => {
    setError("");
    try {
      const res = await payTrackApi.getSummary();
      setSummary(res);
    } catch (err: any) {
      setError(err?.message || "Could not load Pay & Track summary.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSummary();
    }, [loadSummary])
  );

  const fmt = (v: number) => formatCurrency(v, currencySymbol, currencyCode);

  const badgeFor = (tx: UpiTransactionRecord) => {
    if (tx.payment_status === "FAILED" || tx.payment_status === "CANCELLED") {
      return { label: tx.payment_status, bg: colors.roseSoft, color: colors.rose };
    }
    if (tx.verification_status === "BANK_VERIFIED") {
      return { label: "BANK VERIFIED", bg: colors.sageSoft, color: colors.sage };
    }
    if (tx.existing_expense_id) {
      return { label: "SAVED", bg: colors.brandSoft, color: colors.brand };
    }
    if (tx.payment_status === "PENDING" || tx.payment_status === "INITIATED") {
      return { label: "PENDING", bg: colors.amberSoft, color: colors.amber };
    }
    return { label: "REVIEW", bg: colors.surfaceAlt, color: colors.textMuted };
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadSummary();
            }}
            tintColor={colors.brand}
          />
        }
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Arthly Pay &amp; Track</Text>
            <Text style={styles.sub}>Scan merchant UPI QR · Pay via GPay · Auto-track</Text>
          </View>
          <TouchableOpacity
            onPress={() => router.push("/pay-track/history")}
            style={styles.iconBtn}
          >
            <Ionicons name="time-outline" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>

        {/* Hero Scan & Pay Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroBadge}>
            <Ionicons name="shield-checkmark" size={12} color="#6EE7B7" />
            <Text style={styles.heroBadgeText}>PIN-Free · Local Intelligence</Text>
          </View>
          <Text style={styles.heroAmount}>{fmt(summary?.total_upi_expenses || 0)}</Text>
          <Text style={styles.heroLabel}>Total tracked UPI expenses</Text>

          <View style={styles.heroActions}>
            <TouchableOpacity
              style={styles.scanCta}
              activeOpacity={0.85}
              onPress={() => router.push("/pay-track/scanner")}
            >
              <Ionicons name="qr-code-outline" size={20} color="#0F172A" />
              <Text style={styles.scanCtaText}>Scan &amp; Pay QR</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.importCta}
              activeOpacity={0.85}
              onPress={() => router.push("/screenshot-import")}
            >
              <Ionicons name="image-outline" size={18} color="#fff" />
              <Text style={styles.importCtaText}>Import Receipt</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* KPI Grid */}
        <View style={styles.kpiRow}>
          <TouchableOpacity
            style={styles.kpiCard}
            onPress={() => router.push({ pathname: "/pay-track/history", params: { filter: "SUCCESS" } })}
          >
            <Ionicons name="sparkles-outline" size={18} color={colors.sage} />
            <Text style={styles.kpiVal}>{summary?.auto_categorized_count ?? 0}</Text>
            <Text style={styles.kpiLabel}>Auto-Categorized</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.kpiCard}
            onPress={() => router.push({ pathname: "/pay-track/history", params: { filter: "PENDING" } })}
          >
            <Ionicons name="hourglass-outline" size={18} color={colors.amber} />
            <Text style={styles.kpiVal}>{summary?.pending_verification_count ?? 0}</Text>
            <Text style={styles.kpiLabel}>Pending Check</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.kpiCard}
            onPress={() => router.push({ pathname: "/pay-track/history", params: { filter: "FAILED" } })}
          >
            <Ionicons name="close-circle-outline" size={18} color={colors.rose} />
            <Text style={styles.kpiVal}>{summary?.failed_count ?? 0}</Text>
            <Text style={styles.kpiLabel}>Failed / Cancel</Text>
          </TouchableOpacity>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* Recent UPI Transactions */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Recent UPI Activity</Text>
            <TouchableOpacity onPress={() => router.push("/pay-track/history")}>
              <Text style={styles.viewAll}>View all</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.brand} style={{ marginVertical: 20 }} />
          ) : !summary?.recent_transactions?.length ? (
            <View style={styles.emptyWrap}>
              <Ionicons name="qr-code-outline" size={32} color={colors.textLight} />
              <Text style={styles.emptyTitle}>No Pay &amp; Track entries yet</Text>
              <Text style={styles.emptySub}>
                Tap Scan &amp; Pay QR to pay via Google Pay and automatically categorize your expense.
              </Text>
            </View>
          ) : (
            summary.recent_transactions.map((tx) => {
              const b = badgeFor(tx);
              return (
                <TouchableOpacity
                  key={tx.id}
                  style={styles.txRow}
                  onPress={() => {
                    if (!tx.existing_expense_id && tx.payment_status !== "FAILED" && tx.payment_status !== "CANCELLED") {
                      router.push({
                        pathname: "/pay-track/categorize",
                        params: {
                          upiTxId: tx.id,
                          merchantName: tx.merchant_name || "Merchant",
                          merchantUpiId: tx.merchant_upi_id || "",
                          amount: String(tx.amount || ""),
                          categoryId: tx.category_id || "",
                          categoryName: tx.category_name || "Other",
                          confidence: String(tx.confidence_score || 0),
                          paymentMethod: tx.payment_method || "UPI",
                          verificationStatus: tx.verification_status,
                        },
                      });
                    } else {
                      router.push("/pay-track/history");
                    }
                  }}
                >
                  <View style={styles.txIcon}>
                    <Ionicons name="qr-code" size={16} color={colors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.txMerchant} numberOfLines={1}>
                      {tx.merchant_name || tx.merchant_upi_id || "UPI Payment"}
                    </Text>
                    <Text style={styles.txMeta}>
                      {tx.category_name || "Uncategorized"} · {formatDisplayDate(tx.transaction_date)}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 3 }}>
                    <Text style={styles.txAmount}>
                      {tx.amount != null ? fmt(tx.amount) : "—"}
                    </Text>
                    <View style={[styles.badgePill, { backgroundColor: b.bg }]}>
                      <Text style={[styles.badgeText, { color: b.color }]}>{b.label}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>

        <View style={styles.noteBox}>
          <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
          <Text style={styles.noteText}>
            Arthly never collects UPI PINs or bank passwords. Payment callbacks are marked
            unverified until matched with a bank statement.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { padding: 16, paddingBottom: 40, gap: 14 },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    title: { fontSize: 19, fontWeight: "800", color: colors.text },
    sub: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
    heroCard: {
      backgroundColor: colors.heroBg,
      borderRadius: 22,
      padding: 20,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.08)",
      gap: 6,
    },
    heroBadge: {
      flexDirection: "row",
      alignSelf: "flex-start",
      alignItems: "center",
      gap: 5,
      backgroundColor: "rgba(16,185,129,0.2)",
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 99,
    },
    heroBadgeText: { color: "#6EE7B7", fontSize: 10, fontWeight: "700" },
    heroAmount: { color: "#fff", fontSize: 28, fontWeight: "800", marginTop: 6 },
    heroLabel: { color: "#93C5FD", fontSize: 12, fontWeight: "600" },
    heroActions: { flexDirection: "row", gap: 10, marginTop: 12 },
    scanCta: {
      flex: 1.3,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      backgroundColor: "#6EE7B7",
      paddingVertical: 13,
      borderRadius: 14,
    },
    scanCtaText: { color: "#0F172A", fontSize: 13, fontWeight: "800" },
    importCta: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: "rgba(255,255,255,0.14)",
      paddingVertical: 13,
      borderRadius: 14,
    },
    importCtaText: { color: "#fff", fontSize: 12, fontWeight: "700" },
    kpiRow: { flexDirection: "row", gap: 8 },
    kpiCard: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      alignItems: "center",
      gap: 3,
    },
    kpiVal: { fontSize: 18, fontWeight: "800", color: colors.text },
    kpiLabel: { fontSize: 10, fontWeight: "600", color: colors.textMuted, textAlign: "center" },
    errorBox: {
      backgroundColor: colors.roseSoft,
      borderRadius: 12,
      padding: 12,
    },
    errorText: { color: colors.rose, fontSize: 12, fontWeight: "600" },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 10,
    },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    cardTitle: { fontSize: 15, fontWeight: "800", color: colors.text },
    viewAll: { fontSize: 12, fontWeight: "700", color: colors.brand },
    emptyWrap: { alignItems: "center", paddingVertical: 24, gap: 6 },
    emptyTitle: { fontSize: 14, fontWeight: "700", color: colors.text },
    emptySub: { fontSize: 11, color: colors.textMuted, textAlign: "center", maxWidth: 260 },
    txRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    txIcon: {
      width: 36,
      height: 36,
      borderRadius: 11,
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
    },
    txMerchant: { fontSize: 13, fontWeight: "700", color: colors.text },
    txMeta: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
    txAmount: { fontSize: 13, fontWeight: "800", color: colors.text },
    badgePill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
    badgeText: { fontSize: 9, fontWeight: "800" },
    noteBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
    },
    noteText: { flex: 1, fontSize: 11, color: colors.textMuted, lineHeight: 15 },
  });
