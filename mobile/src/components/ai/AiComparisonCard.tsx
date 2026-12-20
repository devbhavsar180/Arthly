import React, { useMemo, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Svg, { G, Line, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { formatCompact, formatCurrency } from "@/lib/format";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

interface MonthSummary {
  label: string;
  short_label?: string;
  expenses: number;
  income: number;
  savings: number;
  expense_count?: number;
}

interface CategoryCompItem {
  category: string;
  prev_amount: number;
  curr_amount: number;
  diff: number;
  pct_change: number | null;
}

interface DailyPoint {
  day: number;
  prev_expense: number;
  curr_expense: number;
}

export interface MobileComparisonData {
  month_1: MonthSummary;
  month_2: MonthSummary;
  is_month_to_date?: boolean;
  expense_diff: number;
  expense_pct_change?: number | null;
  highest_category?: { category: string; amount: number; percentage: number } | null;
  lowest_category?: { category: string; amount: number; percentage: number } | null;
  monthly_bar_series?: { label: string; expenses: number; income: number; savings: number }[];
  category_comparison?: CategoryCompItem[];
  daily_trend_series?: DailyPoint[];
}

export function AiComparisonCard({
  data,
  currencySymbol = "₹",
}: {
  data: MobileComparisonData;
  currencySymbol?: string;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [expanded, setExpanded] = useState(false);

  const m1 = data.month_1;
  const m2 = data.month_2;
  const l1 = m1.short_label || m1.label;
  const l2 = m2.short_label || m2.label;
  const diff = data.expense_diff ?? m2.expenses - m1.expenses;
  const pct =
    data.expense_pct_change !== undefined
      ? data.expense_pct_change
      : m1.expenses > 0
      ? Number((((m2.expenses - m1.expenses) / m1.expenses) * 100).toFixed(1))
      : null;

  const isLower = diff < 0;
  const isHigher = diff > 0;

  const barMax = Math.max(1, m1.expenses, m2.expenses, m1.income, m2.income);
  const dailyPoints = data.daily_trend_series || [];
  const dailyMax = Math.max(
    1,
    ...dailyPoints.flatMap((d) => [d.prev_expense, d.curr_expense])
  );
  const lineW = 280;
  const lineH = 110;
  const padX = 14;
  const padY = 12;
  const usableW = lineW - padX * 2;
  const usableH = lineH - padY * 2;

  const buildPolyline = (key: "prev_expense" | "curr_expense") => {
    if (dailyPoints.length === 0) return "";
    const denom = Math.max(1, dailyPoints.length - 1);
    return dailyPoints
      .map((p, idx) => {
        const x = padX + (idx / denom) * usableW;
        const y = padY + usableH - (p[key] / dailyMax) * usableH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const categoryRows = data.category_comparison || [];
  const catMax = Math.max(
    1,
    ...categoryRows.flatMap((c) => [c.prev_amount, c.curr_amount])
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Ionicons name="stats-chart" size={16} color={colors.brand} />
          <View>
            <Text style={styles.cardTitle}>Monthly Expense Comparison</Text>
            <Text style={styles.cardSub}>
              {m1.label} vs {m2.label}
            </Text>
          </View>
        </View>
        {data.is_month_to_date && (
          <View style={styles.mtdPill}>
            <Text style={styles.mtdText}>MTD</Text>
          </View>
        )}
      </View>

      {/* KPI Row */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiBox}>
          <Text style={styles.kpiLabel}>{l1}</Text>
          <Text style={styles.kpiVal}>{formatCompact(m1.expenses, currencySymbol)}</Text>
        </View>
        <View style={styles.kpiBox}>
          <Text style={styles.kpiLabel}>{l2}</Text>
          <Text style={[styles.kpiVal, { color: colors.brand }]}>
            {formatCompact(m2.expenses, currencySymbol)}
          </Text>
        </View>
        <View
          style={[
            styles.kpiBox,
            isLower
              ? styles.kpiGood
              : isHigher
              ? styles.kpiBad
              : null,
          ]}
        >
          <Text style={styles.kpiLabel}>Change</Text>
          <Text
            style={[
              styles.kpiVal,
              isLower ? { color: colors.sage } : isHigher ? { color: colors.rose } : null,
            ]}
          >
            {pct !== null ? `${pct > 0 ? "+" : ""}${pct}%` : "—"}
          </Text>
        </View>
      </View>

      <Text
        style={[
          styles.diffLine,
          isLower ? { color: colors.sage } : isHigher ? { color: colors.rose } : null,
        ]}
      >
        {isLower ? "↓ " : isHigher ? "↑ " : ""}
        {formatCurrency(Math.abs(diff), currencySymbol)}{" "}
        {isLower ? "less spent" : isHigher ? "more spent" : "no change"} vs {l1}
      </Text>

      {/* Highest & Lowest */}
      {(data.highest_category || data.lowest_category) && (
        <View style={styles.catHighlightRow}>
          {data.highest_category && (
            <View style={styles.highlightPill}>
              <Text style={styles.highlightLabel}>Highest</Text>
              <Text style={styles.highlightVal} numberOfLines={1}>
                {data.highest_category.category} · {formatCompact(data.highest_category.amount, currencySymbol)}
              </Text>
            </View>
          )}
          {data.lowest_category && (
            <View style={styles.highlightPill}>
              <Text style={styles.highlightLabel}>Lowest</Text>
              <Text style={styles.highlightVal} numberOfLines={1}>
                {data.lowest_category.category} · {formatCompact(data.lowest_category.amount, currencySymbol)}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Month-wise Bar Chart */}
      <View style={styles.chartBox}>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.brand }]} />
            <Text style={styles.legendText}>Expenses</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.sage }]} />
            <Text style={styles.legendText}>Income</Text>
          </View>
        </View>
        <Svg width="100%" height={116} viewBox="0 0 280 116">
          {[m1, m2].map((m, i) => {
            const xBase = i === 0 ? 44 : 168;
            const expH = Math.max(4, (m.expenses / barMax) * 76);
            const incH = Math.max(4, (m.income / barMax) * 76);
            return (
              <G key={i}>
                <Rect
                  x={xBase}
                  y={88 - expH}
                  width={26}
                  height={expH}
                  rx={5}
                  fill={colors.brand}
                />
                <Rect
                  x={xBase + 32}
                  y={88 - incH}
                  width={26}
                  height={incH}
                  rx={5}
                  fill={colors.sage}
                />
                <SvgText
                  x={xBase + 29}
                  y={107}
                  fontSize="11"
                  fontWeight="700"
                  fill={colors.textMuted}
                  textAnchor="middle"
                >
                  {m.short_label || m.label}
                </SvgText>
              </G>
            );
          })}
        </Svg>
      </View>

      {/* Expandable Button */}
      <TouchableOpacity
        onPress={() => setExpanded((v) => !v)}
        style={styles.expandBtn}
        activeOpacity={0.85}
      >
        <Text style={styles.expandBtnText}>
          {expanded ? "Hide Detailed Analysis" : "View Detailed Analysis"}
        </Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={16}
          color="#fff"
        />
      </TouchableOpacity>

      {/* Detailed Analysis */}
      {expanded && (
        <View style={styles.detailsWrap}>
          {/* Month-wise Full Summary */}
          {[m1, m2].map((m, idx) => (
            <View key={idx} style={styles.detailCard}>
              <Text style={styles.detailCardTitle}>{m.label}</Text>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Expenses</Text>
                <Text style={styles.detailVal}>{formatCurrency(m.expenses, currencySymbol)}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Income</Text>
                <Text style={[styles.detailVal, { color: colors.sage }]}>
                  {formatCurrency(m.income, currencySymbol)}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Savings</Text>
                <Text style={styles.detailVal}>{formatCurrency(m.savings, currencySymbol)}</Text>
              </View>
            </View>
          ))}

          {/* Daily Trend Line Chart */}
          {dailyPoints.length > 0 && (
            <View style={styles.chartBox}>
              <Text style={styles.detailCardTitle}>Daily Expense Trend</Text>
              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.dot, { backgroundColor: colors.textLight }]} />
                  <Text style={styles.legendText}>{l1}</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.dot, { backgroundColor: colors.brand }]} />
                  <Text style={styles.legendText}>{l2}</Text>
                </View>
              </View>
              <Svg width="100%" height={lineH} viewBox={`0 0 ${lineW} ${lineH}`}>
                <Line
                  x1={padX}
                  y1={padY + usableH}
                  x2={lineW - padX}
                  y2={padY + usableH}
                  stroke={colors.border}
                  strokeWidth={1}
                />
                <Polyline
                  points={buildPolyline("prev_expense")}
                  fill="none"
                  stroke={colors.textLight}
                  strokeWidth={2}
                />
                <Polyline
                  points={buildPolyline("curr_expense")}
                  fill="none"
                  stroke={colors.brand}
                  strokeWidth={2.5}
                />
              </Svg>
            </View>
          )}

          {/* Category Breakdown Bars */}
          {categoryRows.length > 0 && (
            <View style={styles.detailCard}>
              <Text style={styles.detailCardTitle}>Category-wise Breakdown</Text>
              {categoryRows.map((cat) => (
                <View key={cat.category} style={styles.catItem}>
                  <View style={styles.detailRow}>
                    <Text style={styles.catName}>{cat.category}</Text>
                    <Text
                      style={[
                        styles.catDiff,
                        cat.diff < 0
                          ? { color: colors.sage }
                          : cat.diff > 0
                          ? { color: colors.rose }
                          : null,
                      ]}
                    >
                      {cat.pct_change !== null
                        ? `${cat.pct_change > 0 ? "+" : ""}${cat.pct_change}%`
                        : cat.diff > 0
                        ? "New"
                        : "—"}
                    </Text>
                  </View>
                  <View style={styles.dualBarWrap}>
                    <View
                      style={[
                        styles.barPrev,
                        { width: `${Math.max(2, (cat.prev_amount / catMax) * 100)}%` },
                      ]}
                    />
                  </View>
                  <View style={styles.dualBarWrap}>
                    <View
                      style={[
                        styles.barCurr,
                        { width: `${Math.max(2, (cat.curr_amount / catMax) * 100)}%` },
                      ]}
                    />
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.catTiny}>
                      {l1}: {formatCurrency(cat.prev_amount, currencySymbol)}
                    </Text>
                    <Text style={styles.catTinyBold}>
                      {l2}: {formatCurrency(cat.curr_amount, currencySymbol)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    container: {
      marginTop: 10,
      backgroundColor: colors.ivory,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      gap: 10,
    },
    headerRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 8,
    },
    headerLeft: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
    cardTitle: { fontSize: 12, fontWeight: "800", color: colors.text },
    cardSub: { fontSize: 10, color: colors.textMuted },
    mtdPill: {
      backgroundColor: "#FEF3C7",
      borderRadius: 99,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    mtdText: { fontSize: 9, fontWeight: "800", color: "#92400E" },
    kpiRow: { flexDirection: "row", gap: 6 },
    kpiBox: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 8,
    },
    kpiGood: { borderColor: colors.sage, backgroundColor: colors.sage + "15" },
    kpiBad: { borderColor: colors.rose, backgroundColor: colors.rose + "15" },
    kpiLabel: { fontSize: 9, fontWeight: "700", color: colors.textMuted, textTransform: "uppercase" },
    kpiVal: { fontSize: 13, fontWeight: "800", color: colors.text, marginTop: 2 },
    diffLine: { fontSize: 11, fontWeight: "700", color: colors.textMuted },
    catHighlightRow: { flexDirection: "row", gap: 6 },
    highlightPill: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 8,
      paddingVertical: 6,
    },
    highlightLabel: { fontSize: 9, fontWeight: "700", color: colors.textLight },
    highlightVal: { fontSize: 11, fontWeight: "700", color: colors.text, marginTop: 1 },
    chartBox: {
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 6,
    },
    legendRow: { flexDirection: "row", gap: 12 },
    legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    legendText: { fontSize: 10, fontWeight: "600", color: colors.textMuted },
    expandBtn: {
      backgroundColor: colors.brand,
      borderRadius: 10,
      paddingVertical: 9,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    expandBtnText: { fontSize: 12, fontWeight: "700", color: "#fff" },
    detailsWrap: { gap: 8 },
    detailCard: {
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 5,
    },
    detailCardTitle: { fontSize: 11, fontWeight: "800", color: colors.text, marginBottom: 2 },
    detailRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    detailKey: { fontSize: 11, color: colors.textMuted },
    detailVal: { fontSize: 11, fontWeight: "700", color: colors.text },
    catItem: { paddingVertical: 5, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, gap: 3 },
    catName: { fontSize: 11, fontWeight: "700", color: colors.text },
    catDiff: { fontSize: 10, fontWeight: "700", color: colors.textMuted },
    dualBarWrap: { height: 5, borderRadius: 4, backgroundColor: colors.surfaceAlt, overflow: "hidden" },
    barPrev: { height: "100%", borderRadius: 4, backgroundColor: colors.textLight },
    barCurr: { height: "100%", borderRadius: 4, backgroundColor: colors.brand },
    catTiny: { fontSize: 9, color: colors.textLight },
    catTinyBold: { fontSize: 9, fontWeight: "700", color: colors.text },
  });
