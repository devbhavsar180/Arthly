import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { formatCurrency, formatDisplayDate } from "@/lib/format";
import { Transaction, TransactionType } from "@/types";

export default function TransactionsScreen() {
  const { user, currencySymbol } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TransactionType | "">("");
  const [sortBy, setSortBy] = useState<"date" | "amount">("date");
  const [items, setItems] = useState<Transaction[]>([]);
  const [totals, setTotals] = useState({ income: 0, expenses: 0, net: 0 });
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const lastLoadedRef = useRef<{ filterKey: string; at: number }>({ filterKey: "", at: 0 });
  const hasItemsRef = useRef(false);
  const cacheKey = user?.id ? `arthly_tx_cache_${user.id}` : null;

  const fmt = (v: number) => formatCurrency(v, currencySymbol);

  useEffect(() => {
    if (!cacheKey) return;
    AsyncStorage.getItem(cacheKey)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.items)) {
          if (parsed.items.length > 0) hasItemsRef.current = true;
          setItems((prev) => (prev.length > 0 ? prev : parsed.items));
          if (parsed.totals) setTotals(parsed.totals);
          setLoading(false);
        }
      })
      .catch(() => {});
  }, [cacheKey]);

  const loadList = useCallback(
    async (isRefresh = false, force = false) => {
      const filterKey = `${search.trim()}|${typeFilter}|${sortBy}`;
      if (
        !isRefresh &&
        !force &&
        lastLoadedRef.current.filterKey === filterKey &&
        Date.now() - lastLoadedRef.current.at < 30_000
      ) {
        return;
      }

      if (isRefresh) setRefreshing(true);
      else if (!hasItemsRef.current) setLoading(true);
      setLoadError("");
      try {
        const res = await mobileApi.listTransactions({
          search: search.trim() || undefined,
          transaction_type: typeFilter || undefined,
          sort_by: sortBy,
          sort_order: "desc",
          page_size: 100,
        });
        const nextTotals = {
          income: res.total_income,
          expenses: res.total_expenses,
          net: res.net_balance,
        };
        hasItemsRef.current = res.items.length > 0;
        setItems(res.items);
        setTotals(nextTotals);
        lastLoadedRef.current = { filterKey, at: Date.now() };
        if (cacheKey && !search.trim() && !typeFilter && sortBy === "date") {
          AsyncStorage.setItem(
            cacheKey,
            JSON.stringify({ items: res.items, totals: nextTotals })
          ).catch(() => {});
        }
      } catch (err: any) {
        setLoadError(err?.message || "Could not load transactions. Please retry.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [search, typeFilter, sortBy, cacheKey]
  );

  useFocusEffect(
    useCallback(() => {
      loadList(false, false);
    }, [loadList])
  );

  const confirmDelete = (tx: Transaction) => {
    Alert.alert("Delete Transaction", `Remove "${tx.title}" (${fmt(tx.amount)})?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await mobileApi.deleteTransaction(tx.id);
          loadList(false, true);
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.top}>
        <Text style={styles.title}>Transactions</Text>
        <View style={styles.searchWrap}>
          <Ionicons name="search" size={16} color={colors.textLight} />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search by title..."
            placeholderTextColor={colors.textLight}
            returnKeyType="search"
            onSubmitEditing={() => loadList(false, true)}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {(["", "EXPENSE", "INCOME"] as const).map((t) => (
            <TouchableOpacity
              key={t || "ALL"}
              onPress={() => setTypeFilter(t)}
              style={[styles.chip, typeFilter === t && styles.chipActive]}
            >
              <Text style={[styles.chipText, typeFilter === t && styles.chipTextActive]}>
                {t === "" ? "All" : t === "EXPENSE" ? "Expenses" : "Income"}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            onPress={() => setSortBy((s) => (s === "date" ? "amount" : "date"))}
            style={[styles.chip, { marginLeft: 6 }]}
          >
            <Text style={styles.chipText}>Sort: {sortBy === "date" ? "Date" : "Amount"}</Text>
          </TouchableOpacity>
        </ScrollView>

        <View style={styles.summaryStrip}>
          <View style={styles.stripItem}>
            <Text style={styles.stripLabel}>Income</Text>
            <Text style={[styles.stripVal, { color: colors.sage }]}>{fmt(totals.income)}</Text>
          </View>
          <View style={styles.stripItem}>
            <Text style={styles.stripLabel}>Expenses</Text>
            <Text style={styles.stripVal}>{fmt(totals.expenses)}</Text>
          </View>
          <View style={styles.stripItem}>
            <Text style={styles.stripLabel}>Net</Text>
            <Text style={[styles.stripVal, { color: colors.brand }]}>{fmt(totals.net)}</Text>
          </View>
        </View>
      </View>

      {loadError ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            marginHorizontal: 16,
            marginTop: 10,
            padding: 12,
            borderRadius: 12,
            backgroundColor: colors.amberSoft,
            borderWidth: 1,
            borderColor: colors.amber,
          }}
        >
          <Ionicons name="cloud-offline-outline" size={18} color={colors.amber} />
          <Text style={{ flex: 1, fontSize: 12, color: colors.amber, fontWeight: "600" }}>
            {loadError}
          </Text>
          <TouchableOpacity
            onPress={() => loadList(false, true)}
            style={{
              backgroundColor: colors.amber,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 8,
            }}
          >
            <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {loading && !refreshing ? (
        <ActivityIndicator size="large" color={colors.brand} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadList(true)} tintColor={colors.brand} />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No transactions found</Text>
              <Text style={styles.emptySub}>Tap the + button below to record an expense or income.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const isInc = item.transaction_type === "INCOME";
            return (
              <TouchableOpacity
                style={styles.txCard}
                onPress={() =>
                  router.push({ pathname: "/edit-transaction", params: { id: item.id } })
                }
                onLongPress={() => confirmDelete(item)}
              >
                <View style={[styles.txIcon, { backgroundColor: `${item.category_color}22` }]}>
                  <Ionicons
                    name={isInc ? "arrow-up" : "arrow-down"}
                    size={17}
                    color={item.category_color}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.txTitle}>
                    {item.title}
                  </Text>
                  <Text style={styles.txMeta}>
                    {item.category_name}
                    {item.payment_mode ? ` • ${item.payment_mode}` : ""} •{" "}
                    {formatDisplayDate(item.transaction_date)}
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  <Text style={[styles.txAmt, { color: isInc ? colors.sage : colors.text }]}>
                    {isInc ? "+" : "-"}
                    {fmt(item.amount)}
                  </Text>
                  <TouchableOpacity onPress={() => confirmDelete(item)}>
                    <Ionicons name="trash-outline" size={16} color={colors.textLight} />
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    top: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 10 },
    title: { fontSize: 22, fontWeight: "800", color: colors.text },
    searchWrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    searchInput: { flex: 1, fontSize: 14, color: colors.text, padding: 0 },
    chipRow: { flexDirection: "row", gap: 8, alignItems: "center" },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    chipText: { fontSize: 12, fontWeight: "600", color: colors.textMuted },
    chipTextActive: { color: "#FFFFFF" },
    summaryStrip: {
      flexDirection: "row",
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
    },
    stripItem: { flex: 1, alignItems: "center" },
    stripLabel: { fontSize: 10, color: colors.textMuted, fontWeight: "600" },
    stripVal: { fontSize: 13, fontWeight: "800", color: colors.text, marginTop: 2 },
    listContent: { padding: 16, paddingTop: 6, gap: 10, paddingBottom: 32 },
    txCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 13,
    },
    txIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
    txTitle: { fontSize: 14, fontWeight: "700", color: colors.text },
    txMeta: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
    txAmt: { fontSize: 14, fontWeight: "800" },
    emptyBox: { alignItems: "center", paddingVertical: 48 },
    emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.textMuted },
    emptySub: { fontSize: 12, color: colors.textLight, marginTop: 4 },
  });
