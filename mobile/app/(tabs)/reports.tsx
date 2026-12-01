import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { formatCompact, formatCurrency, MONTH_NAMES } from "@/lib/format";
import { EnhancedAnalyticsResponse } from "@/types";

export default function ReportsAndAnalyticsScreen() {
  const { currencySymbol, currencyCode } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [analytics, setAnalytics] = useState<EnhancedAnalyticsResponse | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const loadAnalytics = useCallback(() => {
    mobileApi
      .getEnhancedAnalytics({ month, year })
      .then(setAnalytics)
      .catch(() => { });
  }, [month, year]);

  useFocusEffect(
    useCallback(() => {
      loadAnalytics();
    }, [loadAnalytics])
  );

  const handleDownload = async (
    type: "pdf/summary" | "pdf/expense" | "pdf/income" | "excel" | "csv",
    title: string
  ) => {
    setDownloading(type);
    try {
      await mobileApi.downloadReport(type, { month, year });
    } catch (err) {
      Alert.alert("Export Error", err instanceof ApiError ? err.message : `Failed ${title}`);
    } finally {
      setDownloading(null);
    }
  };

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

  const reports: {
    type: "pdf/summary" | "pdf/expense" | "pdf/income" | "excel" | "csv";
    title: string;
    sub: string;
    icon: any;
    color: string;
  }[] = [
    {
      type: "pdf/summary",
      title: "Monthly Financial Summary PDF",
      sub: "Income, expenses, savings & category peaks",
      icon: "document-text-outline",
      color: colors.brand,
    },
    {
      type: "pdf/expense",
      title: "Expense Report PDF",
      sub: "All monthly expense transactions",
      icon: "trending-down-outline",
      color: colors.rose,
    },
    {
      type: "pdf/income",
      title: "Income Report PDF",
      sub: "Salary, bonus & inflow ledger",
      icon: "trending-up-outline",
      color: colors.sage,
    },
    {
      type: "excel",
      title: "Excel Workbook (.xlsx)",
      sub: "Formatted spreadsheet for analysis",
      icon: "grid-outline",
      color: colors.sage,
    },
    {
      type: "csv",
      title: "CSV Export (.csv)",
      sub: "Raw tabular ledger export",
      icon: "download-outline",
      color: colors.textMuted,
    },
  ];

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Analytics & Reports</Text>
            <Text style={styles.sub}>Insights and shareable PDF, Excel & CSV statements</Text>
          </View>
        </View>

        <View style={styles.monthBar}>
          <TouchableOpacity onPress={prevMonth} style={styles.arrow}>
            <Ionicons name="chevron-back" size={18} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.monthText}>
            {MONTH_NAMES[month - 1]} {year}
          </Text>
          <TouchableOpacity onPress={nextMonth} style={styles.arrow}>
            <Ionicons name="chevron-forward" size={18} color={colors.text} />
          </TouchableOpacity>
        </View>

        {analytics && (
          <>
            <View style={styles.kpiRow}>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiLabel}>{analytics.year} Income</Text>
                <Text style={[styles.kpiVal, { color: colors.sage }]}>
                  {formatCompact(analytics.yearly_income, currencySymbol)}
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiLabel}>{analytics.year} Expense</Text>
                <Text style={[styles.kpiVal, { color: colors.rose }]}>
                  {formatCompact(analytics.yearly_expenses, currencySymbol)}
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiLabel}>Savings Rate</Text>
                <Text style={[styles.kpiVal, { color: colors.brand }]}>
                  {analytics.yearly_savings_rate.toFixed(0)}%
                </Text>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Weekly Spending Breakdown</Text>
              {analytics.weekly_analysis.map((w) => (
                <View key={w.week_label} style={styles.dataRow}>
                  <Text style={styles.rowName}>{w.week_label}</Text>
                  <Text style={styles.rowVal}>
                    Spent {formatCurrency(w.expenses, currencySymbol, currencyCode)} · In{" "}
                    {formatCompact(w.income, currencySymbol)}
                  </Text>
                </View>
              ))}
            </View>

            {analytics.budget_vs_actual.length > 0 && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Budget vs Actual</Text>
                {analytics.budget_vs_actual.map((b) => (
                  <View key={b.category_name} style={styles.dataRow}>
                    <Text style={styles.rowName}>{b.category_name}</Text>
                    <Text style={styles.rowVal}>
                      {formatCompact(b.actual_spent, currencySymbol)} /{" "}
                      {formatCompact(b.budget_limit, currencySymbol)} (
                      {b.utilization_percentage.toFixed(0)}%)
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        <Text style={styles.sectionHeading}>Download & Share Statements</Text>
        {reports.map((r) => (
          <TouchableOpacity
            key={r.type}
            style={styles.reportCard}
            disabled={downloading !== null}
            onPress={() => handleDownload(r.type, r.title)}
          >
            <View style={[styles.reportIcon, { backgroundColor: `${r.color}20` }]}>
              <Ionicons name={r.icon} size={20} color={r.color} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.reportTitle}>{r.title}</Text>
              <Text style={styles.reportSub}>{r.sub}</Text>
            </View>
            {downloading === r.type ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <Ionicons name="share-outline" size={20} color={colors.brand} />
            )}
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { padding: 16, paddingBottom: 32, gap: 12 },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    backBtn: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    title: { fontSize: 20, fontWeight: "800", color: colors.text },
    sub: { fontSize: 11, color: colors.textMuted },
    monthBar: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      backgroundColor: colors.surface,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderWidth: 1,
      borderColor: colors.border,
    },
    arrow: { padding: 4 },
    monthText: { fontSize: 14, fontWeight: "700", color: colors.text },
    kpiRow: { flexDirection: "row", gap: 8 },
    kpiTile: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.border,
    },
    kpiLabel: { fontSize: 10, fontWeight: "700", color: colors.textMuted },
    kpiVal: { fontSize: 16, fontWeight: "800", marginTop: 4 },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 8,
    },
    cardTitle: { fontSize: 14, fontWeight: "800", color: colors.text },
    dataRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 5,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    rowName: { fontSize: 12, fontWeight: "700", color: colors.text },
    rowVal: { fontSize: 12, color: colors.textMuted },
    sectionHeading: { fontSize: 15, fontWeight: "800", color: colors.text, marginTop: 4 },
    reportCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    reportIcon: {
      width: 42,
      height: 42,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    reportTitle: { fontSize: 13, fontWeight: "800", color: colors.text },
    reportSub: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
  });
