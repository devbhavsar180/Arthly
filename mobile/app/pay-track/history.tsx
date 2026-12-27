import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency, formatDisplayDate } from "@/lib/format";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { payTrackApi } from "@/pay-track/api";
import { UpiTransactionRecord } from "@/pay-track/types";

const FILTERS = ["ALL", "SUCCESS", "PENDING", "FAILED"] as const;

export default function PayTrackHistoryScreen() {
  const router = useRouter();
  const { currencySymbol, currencyCode } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const params = useLocalSearchParams<{ filter?: string }>();

  const [filter, setFilter] = useState<string>(params.filter || "ALL");
  const [items, setItems] = useState<UpiTransactionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await payTrackApi.getHistory(filter === "ALL" ? undefined : filter);
      setItems(rows);
    } catch {
      // ignore transient
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filter]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const handleVerify = async (tx: UpiTransactionRecord) => {
    try {
      const res = await payTrackApi.verifyTransaction(tx.id);
      Alert.alert(
        res.is_independently_verified ? "Bank Verified ✅" : "Not Yet Verified",
        res.message + (res.next_steps.length ? "\n\n• " + res.next_steps.join("\n• ") : "")
      );
      await load();
    } catch (err: any) {
      Alert.alert("Verification Check Failed", err?.message || "Please retry.");
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>UPI Transaction History</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.filterRow}>
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f}
            onPress={() => setFilter(f)}
            style={[styles.chip, filter === f && styles.chipActive]}
          >
            <Text style={[styles.chipText, filter === f && styles.chipTextActive]}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading && !refreshing ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: 32 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor={colors.brand}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="receipt-outline" size={32} color={colors.textLight} />
              <Text style={styles.emptyText}>No UPI transactions in this view.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.merchant} numberOfLines={1}>
                  {item.merchant_name || item.merchant_upi_id || "UPI Payment"}
                </Text>
                <Text style={styles.amount}>
                  {item.amount != null
                    ? formatCurrency(item.amount, currencySymbol, currencyCode)
                    : "—"}
                </Text>
              </View>
              <Text style={styles.meta}>
                {item.category_name || "Uncategorized"} · {item.payment_method} ·{" "}
                {formatDisplayDate(item.transaction_date)}
              </Text>
              <View style={styles.badgeRow}>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.payment_status}</Text>
                </View>
                <View
                  style={[
                    styles.badge,
                    item.verification_status === "BANK_VERIFIED"
                      ? { backgroundColor: colors.sageSoft }
                      : { backgroundColor: colors.amberSoft },
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      {
                        color:
                          item.verification_status === "BANK_VERIFIED"
                            ? colors.sage
                            : colors.amber,
                      },
                    ]}
                  >
                    {item.verification_status}
                  </Text>
                </View>
                {item.existing_expense_id && (
                  <View style={[styles.badge, { backgroundColor: colors.brandSoft }]}>
                    <Text style={[styles.badgeText, { color: colors.brand }]}>IN EXPENSES</Text>
                  </View>
                )}
              </View>
              <View style={styles.actions}>
                {item.verification_status !== "BANK_VERIFIED" && (
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => handleVerify(item)}
                  >
                    <Ionicons name="shield-checkmark-outline" size={14} color={colors.brand} />
                    <Text style={styles.actionText}>Verify with Bank Statement</Text>
                  </TouchableOpacity>
                )}
                {!item.existing_expense_id &&
                  item.payment_status !== "FAILED" &&
                  item.payment_status !== "CANCELLED" && (
                    <TouchableOpacity
                      style={[styles.actionBtn, { borderColor: colors.sage }]}
                      onPress={() =>
                        router.push({
                          pathname: "/pay-track/categorize",
                          params: {
                            upiTxId: item.id,
                            merchantName: item.merchant_name || "Merchant",
                            merchantUpiId: item.merchant_upi_id || "",
                            amount: String(item.amount || ""),
                            categoryId: item.category_id || "",
                            categoryName: item.category_name || "Other",
                            confidence: String(item.confidence_score || 0),
                            paymentMethod: item.payment_method || "UPI",
                            verificationStatus: item.verification_status,
                          },
                        })
                      }
                    >
                      <Text style={[styles.actionText, { color: colors.sage }]}>Save Expense</Text>
                    </TouchableOpacity>
                  )}
              </View>
            </View>
          )}
        />
      )}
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
    filterRow: { flexDirection: "row", gap: 8, padding: 12 },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 99,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    chipText: { fontSize: 11, fontWeight: "700", color: colors.textMuted },
    chipTextActive: { color: "#fff" },
    list: { paddingHorizontal: 14, paddingBottom: 32, gap: 10 },
    empty: { alignItems: "center", paddingVertical: 48, gap: 8 },
    emptyText: { fontSize: 13, color: colors.textMuted },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 6,
    },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    merchant: { flex: 1, fontSize: 14, fontWeight: "800", color: colors.text, paddingRight: 8 },
    amount: { fontSize: 15, fontWeight: "800", color: colors.text },
    meta: { fontSize: 11, color: colors.textMuted },
    badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
    badge: {
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
    },
    badgeText: { fontSize: 9, fontWeight: "800", color: colors.textMuted },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
    actionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.brand,
    },
    actionText: { fontSize: 11, fontWeight: "700", color: colors.brand },
  });
