import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ActivityIndicator,
  Image,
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
import {
  CategoryBarsList,
  ExpenseDonutChart,
  IncomeVsExpenseChart,
} from "@/components/Charts";
import { BrandFooter } from "@/components/BrandFooter";
import { mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { formatCurrency, formatDisplayDate, MONTH_NAMES } from "@/lib/format";
import { BudgetPeriodSummary, DashboardResponse } from "@/types";

export default function HomeDashboardScreen() {
  const { user, currencySymbol, currencyCode } = useAuth();
  const { theme, colors, logoSource, toggleTheme } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [budgets, setBudgets] = useState<BudgetPeriodSummary | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const cacheKey = user?.id ? `arthly_dash_cache_${user.id}_${year}_${month}` : null;
  const lastLoadedRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });

  // Immediately restore cached dashboard so updates / cold starts never show blank ₹0.00
  useEffect(() => {
    if (!cacheKey) return;
    AsyncStorage.getItem(cacheKey)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as DashboardResponse;
          setData((prev) => prev || parsed);
          setLoading(false);
        }
      })
      .catch(() => {});
  }, [cacheKey]);

  const loadData = useCallback(
    async (force = false) => {
      const periodKey = `${user?.id || "anon"}_${year}_${month}`;
      // Skip redundant re-fetches when quickly switching tabs (45s fresh window)
      if (
        !force &&
        lastLoadedRef.current.key === periodKey &&
        Date.now() - lastLoadedRef.current.at < 45_000
      ) {
        setRefreshing(false);
        return;
      }

      setLoadError("");
      try {
        // Step 1: Load Dashboard FIRST (avoids parallel cold-start burst / Render 429)
        const dash = await mobileApi.getDashboard({ month, year });
        setData(dash);
        lastLoadedRef.current = { key: periodKey, at: Date.now() };
        if (cacheKey) {
          AsyncStorage.setItem(cacheKey, JSON.stringify(dash)).catch(() => {});
        }
        setLoading(false);

        // Step 2: Quietly fetch budgets + unread count (limit=1 instead of 200 full rows!)
        const [budRes, notifRes] = await Promise.allSettled([
          mobileApi.getBudgets({ month, year }),
          mobileApi.listNotifications(true, 1),
        ]);
        if (budRes.status === "fulfilled") setBudgets(budRes.value);
        if (notifRes.status === "fulfilled") setUnreadCount(notifRes.value.unread_count || 0);
      } catch (err: any) {
        setLoadError(
          err?.message || "Could not load your latest data. Server may be waking up."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [cacheKey, month, year, user?.id]
  );

  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData])
  );

  const prevMonth = () => {
    if (month === 1) {
      setMonth(12);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (month === 12) {
      setMonth(1);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const firstName = user?.full_name?.split(" ")[0] || "there";
  const warningBudgets = [
    ...(budgets?.overall_budget && budgets.overall_budget.alert_status !== "OK"
      ? [budgets.overall_budget]
      : []),
    ...(budgets?.category_budgets.filter((b) => b.alert_status !== "OK") || []),
  ];

  const monthlyIncome = data?.monthly_summary.total_monthly_income || 0;
  const monthlyExpenses = data?.monthly_summary.total_monthly_expenses || 0;
  const monthlySavings = data?.monthly_summary.total_savings || 0;
  const savingsRate =
    monthlyIncome > 0 ? Math.max(0, (monthlySavings / monthlyIncome) * 100) : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadData(true);
            }}
            tintColor={colors.brand}
          />
        }
      >
        {/* Top Bar */}
        <View style={styles.topRow}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Image
              source={logoSource}
              style={{ width: 38, height: 38, borderRadius: 10 }}
              resizeMode="contain"
            />
            <View>
              <Text style={styles.brandBadge}>ARTHLY</Text>
              <Text style={styles.greeting}>Hi, {firstName}</Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={toggleTheme}
              accessibilityLabel={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              <Ionicons
                name={theme === "dark" ? "sunny-outline" : "moon-outline"}
                size={20}
                color={colors.text}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => router.push("/(tabs)/reports")}
            >
              <Ionicons name="bar-chart-outline" size={20} color={colors.text} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => router.push("/notifications")}
            >
              <Ionicons name="notifications-outline" size={20} color={colors.text} />
              {unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Month Switcher */}
        <View style={styles.monthBar}>
          <TouchableOpacity onPress={prevMonth} style={styles.monthArrow}>
            <Ionicons name="chevron-back" size={18} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.monthTitle}>
            {MONTH_NAMES[month - 1]} {year}
          </Text>
          <TouchableOpacity onPress={nextMonth} style={styles.monthArrow}>
            <Ionicons name="chevron-forward" size={18} color={colors.text} />
          </TouchableOpacity>
        </View>

        {loadError ? (
          <View style={styles.alertBanner}>
            <Ionicons name="cloud-offline-outline" size={20} color={colors.amber} />
            <View style={{ flex: 1 }}>
              <Text style={styles.alertTitle}>Sync Issue</Text>
              <Text style={styles.alertSub}>{loadError}</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setRefreshing(true);
                loadData(true);
              }}
              style={{
                backgroundColor: colors.amber,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 8,
              }}
            >
              <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Hero Balance Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <Text style={styles.heroLabel}>Net Remaining Balance</Text>
            <Text style={styles.ratePill}>{savingsRate.toFixed(1)}% savings rate</Text>
          </View>
          <Text style={styles.heroValue}>
            {formatCurrency(data?.cards.remaining_balance || 0, currencySymbol, currencyCode)}
          </Text>
          <View style={styles.heroSplit}>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroSubLabel}>Month Income</Text>
              <Text style={styles.heroIncome}>
                {formatCurrency(monthlyIncome, currencySymbol, currencyCode)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroSubLabel}>Month Expenses</Text>
              <Text style={styles.heroExpense}>
                {formatCurrency(monthlyExpenses, currencySymbol, currencyCode)}
              </Text>
            </View>
          </View>
        </View>

        {/* Quick Primary Buttons */}
        <View style={styles.primaryActions}>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: colors.rose }]}
            onPress={() => router.push("/add-expense")}
          >
            <Ionicons name="remove-circle-outline" size={18} color="#fff" />
            <Text style={styles.primaryBtnText}>Add Expense</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: colors.sage }]}
            onPress={() => router.push("/add-income")}
          >
            <Ionicons name="add-circle-outline" size={18} color="#fff" />
            <Text style={styles.primaryBtnText}>Add Income</Text>
          </TouchableOpacity>
        </View>

        {/* Smart Capture Strip */}
        <View style={styles.smartRow}>
          <TouchableOpacity
            style={styles.smartPill}
            onPress={() => router.push("/ai-assistant")}
          >
            <Ionicons name="sparkles-outline" size={16} color={colors.brand} />
            <Text style={styles.smartPillText}>Arthly AI</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.smartPill}
            onPress={() => router.push("/screenshot-import")}
          >
            <Ionicons name="scan-outline" size={16} color={colors.brand} />
            <Text style={styles.smartPillText}>Scan UPI</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.smartPill}
            onPress={() => router.push("/voice-entry")}
          >
            <Ionicons name="mic-outline" size={16} color={colors.indigo} />
            <Text style={styles.smartPillText}>Voice</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.smartPill}
            onPress={() => router.push("/budgets")}
          >
            <Ionicons name="speedometer-outline" size={16} color={colors.amber} />
            <Text style={styles.smartPillText}>Budgets</Text>
          </TouchableOpacity>
        </View>

        {/* Budget Alert Banner */}
        {warningBudgets.length > 0 && (
          <TouchableOpacity
            style={styles.alertBanner}
            onPress={() => router.push("/budgets")}
          >
            <Ionicons name="warning-outline" size={20} color={colors.amber} />
            <View style={{ flex: 1 }}>
              <Text style={styles.alertTitle}>
                {warningBudgets.length} Budget Alert{warningBudgets.length > 1 ? "s" : ""}
              </Text>
              <Text style={styles.alertSub} numberOfLines={1}>
                {warningBudgets
                  .map(
                    (b) =>
                      `${b.is_overall ? "Overall" : b.category_name} (${b.utilization_percentage.toFixed(0)}%)`
                  )
                  .join(" · ")}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.amber} />
          </TouchableOpacity>
        )}

        {loading && !data ? (
          <ActivityIndicator style={{ marginVertical: 24 }} color={colors.brand} />
        ) : (
          data && (
            <>
              {/* Summary Tiles */}
              <View style={styles.kpiGrid}>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Total Income</Text>
                  <Text style={[styles.kpiVal, { color: colors.sage }]}>
                    {formatCurrency(data.cards.total_income, currencySymbol, currencyCode)}
                  </Text>
                </View>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Total Expenses</Text>
                  <Text style={[styles.kpiVal, { color: colors.rose }]}>
                    {formatCurrency(data.cards.total_expenses, currencySymbol, currencyCode)}
                  </Text>
                </View>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Total Savings</Text>
                  <Text style={[styles.kpiVal, { color: colors.brand }]}>
                    {formatCurrency(data.cards.total_savings, currencySymbol, currencyCode)}
                  </Text>
                </View>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>Avg Daily Spend</Text>
                  <Text style={styles.kpiVal}>
                    {formatCurrency(
                      data.monthly_summary.average_daily_expense,
                      currencySymbol,
                      currencyCode
                    )}
                  </Text>
                </View>
              </View>

              {/* Charts */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Expense Breakdown</Text>
                <ExpenseDonutChart
                  data={data.expense_breakdown}
                  currencySymbol={currencySymbol}
                />
              </View>

              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Income vs Expenses</Text>
                <IncomeVsExpenseChart
                  data={data.income_vs_expense}
                  currencySymbol={currencySymbol}
                />
              </View>

              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Top Categories</Text>
                <CategoryBarsList
                  data={data.category_analysis.slice(0, 5)}
                  currencySymbol={currencySymbol}
                />
              </View>

              {/* Recent Transactions */}
              <View style={styles.sectionCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionTitle}>Recent Activity</Text>
                  <TouchableOpacity onPress={() => router.push("/(tabs)/transactions")}>
                    <Text style={styles.viewAll}>View all →</Text>
                  </TouchableOpacity>
                </View>

                {data.recent_transactions.length === 0 ? (
                  <Text style={styles.emptyText}>No transactions logged for this month.</Text>
                ) : (
                  data.recent_transactions.map((tx) => {
                    const isIncome = tx.transaction_type === "INCOME";
                    return (
                      <TouchableOpacity
                        key={tx.id}
                        style={styles.txRow}
                        onPress={() =>
                          router.push({
                            pathname: "/edit-transaction",
                            params: { id: tx.id },
                          })
                        }
                      >
                        <View
                          style={[
                            styles.txIcon,
                            { backgroundColor: `${tx.category_color || colors.brand}22` },
                          ]}
                        >
                          <Ionicons
                            name={isIncome ? "arrow-up" : "arrow-down"}
                            size={16}
                            color={tx.category_color || colors.brand}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.txTitle} numberOfLines={1}>
                            {tx.title}
                          </Text>
                          <Text style={styles.txMeta}>
                            {tx.category_name} · {formatDisplayDate(tx.transaction_date)}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.txAmount,
                            { color: isIncome ? colors.sage : colors.text },
                          ]}
                        >
                          {isIncome ? "+" : "-"}
                          {formatCurrency(tx.amount, currencySymbol, currencyCode)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            </>
          )
        )}

        <BrandFooter compact />
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { padding: 16, paddingBottom: 104, gap: 14 },
    topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    brandBadge: {
      fontSize: 10,
      fontWeight: "800",
      color: colors.brand,
      letterSpacing: 1.5,
    },
    greeting: { fontSize: 22, fontWeight: "800", color: colors.text },
    headerActions: { flexDirection: "row", gap: 8 },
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
    badge: {
      position: "absolute",
      top: -4,
      right: -4,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: colors.rose,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 4,
    },
    badgeText: { color: "#fff", fontSize: 10, fontWeight: "800" },
    monthBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: colors.surface,
      borderRadius: 14,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderWidth: 1,
      borderColor: colors.border,
    },
    monthArrow: { padding: 4 },
    monthTitle: { fontSize: 14, fontWeight: "700", color: colors.text },
    heroCard: {
      backgroundColor: colors.heroBg,
      borderRadius: 22,
      padding: 20,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.08)",
    },
    heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    heroLabel: { color: "#BFDBFE", fontSize: 12, fontWeight: "600" },
    ratePill: {
      color: "#ECFDF5",
      backgroundColor: "rgba(16, 185, 129, 0.25)",
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 99,
      fontSize: 11,
      fontWeight: "700",
    },
    heroValue: { color: "#fff", fontSize: 28, fontWeight: "800", marginTop: 6 },
    heroSplit: {
      flexDirection: "row",
      gap: 12,
      marginTop: 16,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: "rgba(255,255,255,0.15)",
    },
    heroSubLabel: { color: "#93C5FD", fontSize: 11, fontWeight: "600" },
    heroIncome: { color: "#6EE7B7", fontSize: 15, fontWeight: "700", marginTop: 2 },
    heroExpense: { color: "#FDA4AF", fontSize: 15, fontWeight: "700", marginTop: 2 },
    primaryActions: { flexDirection: "row", gap: 10 },
    primaryBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 12,
      borderRadius: 14,
    },
    primaryBtnText: { color: "#fff", fontSize: 14, fontWeight: "700" },
    smartRow: { flexDirection: "row", gap: 8 },
    smartPill: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingVertical: 10,
    },
    smartPillText: { fontSize: 12, fontWeight: "700", color: colors.text },
    alertBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: colors.amberSoft,
      borderColor: colors.amber,
      borderWidth: 1,
      borderRadius: 14,
      padding: 12,
    },
    alertTitle: { fontSize: 13, fontWeight: "700", color: colors.text },
    alertSub: { fontSize: 11, color: colors.amber, marginTop: 1 },
    kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    kpiCard: {
      width: "48%",
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    kpiLabel: { fontSize: 11, fontWeight: "600", color: colors.textMuted },
    kpiVal: { fontSize: 15, fontWeight: "800", color: colors.text, marginTop: 4 },
    sectionCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,
    },
    sectionTitle: { fontSize: 15, fontWeight: "800", color: colors.text },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    viewAll: { fontSize: 12, fontWeight: "700", color: colors.brand },
    emptyText: { fontSize: 12, color: colors.textMuted, paddingVertical: 10 },
    txRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    txIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    txTitle: { fontSize: 13, fontWeight: "700", color: colors.text },
    txMeta: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
    txAmount: { fontSize: 13, fontWeight: "800" },
  });
