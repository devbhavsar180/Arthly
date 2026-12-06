"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "@/lib/theme-context";
import { AiChartPayload } from "@/types";

const PALETTE = [
  "#059669",
  "#2563EB",
  "#F97316",
  "#8B5CF6",
  "#EC4899",
  "#0EA5E9",
  "#EAB308",
  "#EF4444",
];

export function WebAiChartCard({
  chart,
  currencySymbol,
}: {
  chart: AiChartPayload;
  currencySymbol: string;
}) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const gridStroke = isDark ? "#334155" : "#E2E8F0";
  const tickColor = isDark ? "#94A3B8" : "#64748B";
  const tooltipStyle = {
    backgroundColor: isDark ? "#0F172A" : "#FFFFFF",
    borderColor: isDark ? "#334155" : "#E2E8F0",
    borderRadius: "12px",
    color: isDark ? "#F8FAFC" : "#0F172A",
    fontSize: "12px",
  };

  if (!chart.data || chart.data.length === 0) return null;

  const hasSecondary = chart.data.some(
    (d) => d.secondary_value !== undefined && d.secondary_value !== null
  );

  return (
    <div className="mt-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
      <div className="mb-3">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">{chart.title}</h4>
        {chart.subtitle && (
          <p className="text-xs text-slate-500 dark:text-slate-400">{chart.subtitle}</p>
        )}
      </div>

      <div className="w-full h-60">
        {chart.chart_type === "pie" ? (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chart.data}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={52}
                outerRadius={82}
                paddingAngle={2}
              >
                {chart.data.map((entry, idx) => (
                  <Cell key={idx} fill={entry.color || PALETTE[idx % PALETTE.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value: any) => `${currencySymbol}${Number(value).toLocaleString()}`}
              />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
            </PieChart>
          </ResponsiveContainer>
        ) : chart.chart_type === "line" ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chart.data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: tickColor }} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value: any) => `${currencySymbol}${Number(value).toLocaleString()}`}
              />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              <Line
                type="monotone"
                dataKey="value"
                name={chart.primary_label}
                stroke="#059669"
                strokeWidth={2.5}
                dot={{ r: 3 }}
              />
              {hasSecondary && (
                <Line
                  type="monotone"
                  dataKey="secondary_value"
                  name={chart.secondary_label || "Secondary"}
                  stroke="#2563EB"
                  strokeWidth={2.2}
                  dot={{ r: 3 }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart.data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: tickColor }} />
              <YAxis tick={{ fontSize: 11, fill: tickColor }} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value: any) => `${currencySymbol}${Number(value).toLocaleString()}`}
              />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              <Bar
                dataKey="value"
                name={chart.primary_label}
                fill="#059669"
                radius={[6, 6, 0, 0]}
              />
              {hasSecondary && (
                <Bar
                  dataKey="secondary_value"
                  name={chart.secondary_label || "Previous"}
                  fill="#6366F1"
                  radius={[6, 6, 0, 0]}
                />
              )}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
