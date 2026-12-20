"use client";

import React, { useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import {
  TrendingDown,
  TrendingUp,
  Minus,
  ChevronDown,
  ChevronUp,
  Award,
  ArrowDownCircle,
  CalendarClock,
  BarChart3,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";

export interface ComparisonMonthSummary {
  label: string;
  short_label?: string;
  year?: number;
  month?: number;
  expenses: number;
  income: number;
  savings: number;
  savings_rate?: number;
  expense_count?: number;
  income_count?: number;
  total_count?: number;
}

export interface ComparisonCategoryItem {
  category: string;
  prev_amount: number;
  curr_amount: number;
  diff: number;
  pct_change: number | null;
}

export interface ComparisonDailyPoint {
  day: number;
  prev_expense: number;
  curr_expense: number;
}

export interface MonthlyComparisonData {
  month_1: ComparisonMonthSummary;
  month_2: ComparisonMonthSummary;
  is_month_to_date?: boolean;
  expense_diff: number;
  expense_pct_change?: number | null;
  direction?: "increase" | "decrease" | "same";
  highest_category?: { category: string; amount: number; percentage: number; count: number } | null;
  lowest_category?: { category: string; amount: number; percentage: number; count: number } | null;
  monthly_bar_series?: { label: string; expenses: number; income: number; savings: number }[];
  category_comparison?: ComparisonCategoryItem[];
  daily_trend_series?: ComparisonDailyPoint[];
}

export function AiComparisonCard({
  data,
  currencySymbol = "₹",
  currencyCode = "INR",
}: {
  data: MonthlyComparisonData;
  currencySymbol?: string;
  currencyCode?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  const fmt = (v: number) => formatCurrency(v, currencySymbol, currencyCode);
  const m1 = data.month_1;
  const m2 = data.month_2;
  const diff = data.expense_diff ?? m2.expenses - m1.expenses;
  const pct =
    data.expense_pct_change !== undefined
      ? data.expense_pct_change
      : m1.expenses > 0
      ? Number((((m2.expenses - m1.expenses) / m1.expenses) * 100).toFixed(1))
      : null;

  const isLower = diff < 0;
  const isHigher = diff > 0;
  const l1Short = m1.short_label || m1.label;
  const l2Short = m2.short_label || m2.label;

  const barData =
    data.monthly_bar_series && data.monthly_bar_series.length > 0
      ? data.monthly_bar_series
      : [
          { label: l1Short, expenses: m1.expenses, income: m1.income, savings: m1.savings },
          { label: l2Short, expenses: m2.expenses, income: m2.income, savings: m2.savings },
        ];

  const categoryRows = data.category_comparison || [];
  const topChartCategories = categoryRows.slice(0, 6);
  const dailySeries = (data.daily_trend_series || []).filter(
    (d) => d.prev_expense > 0 || d.curr_expense > 0 || d.day % 5 === 0 || d.day === 1
  );

  return (
    <div className="mt-3 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-900/70 p-3.5 sm:p-4 space-y-3.5">
      {/* Title Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-brand-600/10 text-brand-600 dark:bg-brand-500/20 dark:text-brand-300 flex items-center justify-center">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
              Monthly Expense Comparison
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {m1.label} vs {m2.label}
            </p>
          </div>
        </div>
        {data.is_month_to_date && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
            <CalendarClock className="w-3 h-3" />
            Month-to-Date
          </span>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {l1Short}
          </p>
          <p className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
            {fmt(m1.expenses)}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">
            {m1.expense_count ?? 0} expense(s)
          </p>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {l2Short}
          </p>
          <p className="text-base font-extrabold text-brand-700 dark:text-brand-300 tabular-nums mt-0.5">
            {fmt(m2.expenses)}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">
            {m2.expense_count ?? 0} expense(s)
          </p>
        </div>

        <div
          className={`rounded-xl border p-3 ${
            isLower
              ? "bg-emerald-50/90 border-emerald-200 dark:bg-emerald-950/50 dark:border-emerald-800/70"
              : isHigher
              ? "bg-rose-50/90 border-rose-200 dark:bg-rose-950/50 dark:border-rose-800/70"
              : "bg-white border-slate-200/70 dark:bg-slate-800/90 dark:border-slate-700/70"
          }`}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Difference
          </p>
          <div className="flex items-center gap-1.5 mt-0.5">
            {isLower ? (
              <TrendingDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : isHigher ? (
              <TrendingUp className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            ) : (
              <Minus className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            <p
              className={`text-sm font-extrabold tabular-nums ${
                isLower
                  ? "text-emerald-700 dark:text-emerald-300"
                  : isHigher
                  ? "text-rose-700 dark:text-rose-300"
                  : "text-slate-700 dark:text-slate-200"
              }`}
            >
              {fmt(Math.abs(diff))} {isLower ? "less" : isHigher ? "more" : "same"}
            </p>
          </div>
          <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {pct !== null ? `${pct > 0 ? "+" : ""}${pct}% vs ${l1Short}` : "No prior baseline"}
          </p>
        </div>
      </div>

      {/* Highest & Lowest Categories */}
      {(data.highest_category || data.lowest_category) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {data.highest_category && (
            <div className="flex items-center gap-2 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2">
              <Award className="w-4 h-4 text-amber-500 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                  Highest Category
                </p>
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {data.highest_category.category} · {fmt(data.highest_category.amount)}
                </p>
              </div>
            </div>
          )}
          {data.lowest_category && (
            <div className="flex items-center gap-2 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2">
              <ArrowDownCircle className="w-4 h-4 text-emerald-500 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                  Lowest Category
                </p>
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {data.lowest_category.category} · {fmt(data.lowest_category.amount)}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Primary Month-wise Expense & Income Bar Chart */}
      <div className="rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 p-3">
        <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-2">
          Month-wise Expenses vs Income
        </p>
        <div className="w-full h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={barData} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
              <YAxis tick={{ fontSize: 10, fill: "#64748b" }} />
              <Tooltip
                formatter={(value: number) => fmt(Number(value || 0))}
                contentStyle={{
                  borderRadius: 10,
                  border: "1px solid #e2e8f0",
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="expenses" name="Expenses" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={44} />
              <Bar dataKey="income" name="Income" fill="#059669" radius={[6, 6, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Expandable Button */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white transition shadow-xs"
      >
        {expanded ? (
          <>
            <ChevronUp className="w-4 h-4" />
            Hide Detailed Analysis
          </>
        ) : (
          <>
            <ChevronDown className="w-4 h-4" />
            View Detailed Analysis
          </>
        )}
      </button>

      {/* Expanded Detailed Analysis */}
      {expanded && (
        <div className="space-y-3 pt-1">
          {/* Month-wise Breakdown Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[m1, m2].map((m, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 p-3 space-y-1 text-xs"
              >
                <p className="font-bold text-slate-900 dark:text-white">{m.label}</p>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Expenses</span>
                  <span className="font-bold tabular-nums">{fmt(m.expenses)}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Income</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {fmt(m.income)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-700/70">
                  <span>Net Savings</span>
                  <span className="font-bold tabular-nums">{fmt(m.savings)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Daily Expense Trends Line Chart */}
          {dailySeries.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 p-3">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-2">
                Daily Expense Trend
              </p>
              <div className="w-full h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={data.daily_trend_series || []}
                    margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: "#64748b" }} />
                    <YAxis tick={{ fontSize: 10, fill: "#64748b" }} />
                    <Tooltip
                      formatter={(value: number) => fmt(Number(value || 0))}
                      labelFormatter={(label) => `Day ${label}`}
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #e2e8f0",
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line
                      type="monotone"
                      dataKey="prev_expense"
                      name={l1Short}
                      stroke="#94A3B8"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="curr_expense"
                      name={l2Short}
                      stroke="#2563EB"
                      strokeWidth={2.2}
                      dot={{ r: 2 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Category-wise Comparison Chart */}
          {topChartCategories.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 p-3">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-2">
                Category-wise Comparison (Top {topChartCategories.length})
              </p>
              <div className="w-full h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topChartCategories}
                    margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={false} />
                    <XAxis dataKey="category" tick={{ fontSize: 10, fill: "#64748b" }} />
                    <YAxis tick={{ fontSize: 10, fill: "#64748b" }} />
                    <Tooltip
                      formatter={(value: number) => fmt(Number(value || 0))}
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #e2e8f0",
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="prev_amount" name={l1Short} fill="#94A3B8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="curr_amount" name={l2Short} fill="#4F46E5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Individual Category Breakdown Table */}
          {categoryRows.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 overflow-hidden">
              <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                Category Breakdown Table
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold">Category</th>
                      <th className="text-right px-2 py-2 font-semibold">{l1Short}</th>
                      <th className="text-right px-2 py-2 font-semibold">{l2Short}</th>
                      <th className="text-right px-3 py-2 font-semibold">Change</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                    {categoryRows.map((row) => (
                      <tr key={row.category}>
                        <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100">
                          {row.category}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {fmt(row.prev_amount)}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-bold text-slate-900 dark:text-white">
                          {fmt(row.curr_amount)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right tabular-nums font-bold ${
                            row.diff < 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : row.diff > 0
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-slate-400"
                          }`}
                        >
                          {row.diff === 0
                            ? "—"
                            : `${row.diff > 0 ? "+" : ""}${fmt(row.diff)}${
                                row.pct_change !== null ? ` (${row.pct_change > 0 ? "+" : ""}${row.pct_change}%)` : ""
                              }`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
