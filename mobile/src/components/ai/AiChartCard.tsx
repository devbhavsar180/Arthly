import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Line, Path, Polyline, Rect } from "react-native-svg";
import { AiChartPayload } from "@/types";
import { formatCompact } from "@/lib/format";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

const CHART_PALETTE = [
  "#059669",
  "#2563EB",
  "#F97316",
  "#8B5CF6",
  "#EC4899",
  "#0EA5E9",
  "#EAB308",
  "#EF4444",
];

export function AiChartCard({
  chart,
  currencySymbol,
}: {
  chart: AiChartPayload;
  currencySymbol: string;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!chart.data || chart.data.length === 0) {
    return null;
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{chart.title}</Text>
      {chart.subtitle ? <Text style={styles.subtitle}>{chart.subtitle}</Text> : null}

      {chart.chart_type === "pie" && (
        <PieChartView chart={chart} colors={colors} styles={styles} currencySymbol={currencySymbol} />
      )}

      {(chart.chart_type === "bar" || chart.chart_type === "comparison") && (
        <BarComparisonView chart={chart} colors={colors} styles={styles} currencySymbol={currencySymbol} />
      )}

      {chart.chart_type === "line" && (
        <LineChartView chart={chart} colors={colors} styles={styles} currencySymbol={currencySymbol} />
      )}
    </View>
  );
}

function PieChartView({
  chart,
  colors,
  styles,
  currencySymbol,
}: {
  chart: AiChartPayload;
  colors: AppThemeColors;
  styles: ReturnType<typeof createStyles>;
  currencySymbol: string;
}) {
  const size = 128;
  const strokeWidth = 20;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = chart.data.reduce((s, d) => s + Math.max(0, d.value), 0);

  let cumulative = 0;
  const items = chart.data.slice(0, 6).map((d, idx) => {
    const val = Math.max(0, d.value);
    const ratio = total > 0 ? val / total : 0;
    const strokeDasharray = `${ratio * circumference} ${circumference}`;
    const rotation = (cumulative / (total || 1)) * 360 - 90;
    cumulative += val;
    return {
      ...d,
      color: d.color || CHART_PALETTE[idx % CHART_PALETTE.length],
      pct: total > 0 ? Math.round((val / total) * 100) : 0,
      strokeDasharray,
      rotation,
    };
  });

  return (
    <View style={styles.pieWrap}>
      <View style={styles.pieSvgBox}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={colors.surfaceAlt}
            strokeWidth={strokeWidth}
            fill="none"
          />
          {items.map((seg, i) => (
            <G key={`${seg.label}-${i}`} rotation={seg.rotation} origin={`${size / 2}, ${size / 2}`}>
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={seg.strokeDasharray}
                fill="none"
              />
            </G>
          ))}
        </Svg>
        <View style={styles.pieCenter}>
          <Text style={styles.pieCenterLabel}>Total</Text>
          <Text style={styles.pieCenterVal}>{formatCompact(total, currencySymbol)}</Text>
        </View>
      </View>

      <View style={styles.legendCol}>
        {items.map((item, i) => (
          <View key={`${item.label}-${i}`} style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: item.color }]} />
            <Text style={styles.legendLabel} numberOfLines={1}>
              {item.label}
            </Text>
            <Text style={styles.legendVal}>
              {formatCompact(item.value, currencySymbol)} ({item.pct}%)
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function BarComparisonView({
  chart,
  colors,
  styles,
  currencySymbol,
}: {
  chart: AiChartPayload;
  colors: AppThemeColors;
  styles: ReturnType<typeof createStyles>;
  currencySymbol: string;
}) {
  const hasSecondary = chart.data.some((d) => d.secondary_value !== undefined && d.secondary_value !== null);
  const maxVal = Math.max(
    1,
    ...chart.data.flatMap((d) => [d.value || 0, d.secondary_value || 0])
  );

  return (
    <View style={{ gap: 8 }}>
      {hasSecondary && (
        <View style={styles.inlineLegend}>
          <View style={styles.legendChip}>
            <View style={[styles.dot, { backgroundColor: colors.brand }]} />
            <Text style={styles.legendMeta}>{chart.primary_label}</Text>
          </View>
          {chart.secondary_label ? (
            <View style={styles.legendChip}>
              <View style={[styles.dot, { backgroundColor: colors.indigo }]} />
              <Text style={styles.legendMeta}>{chart.secondary_label}</Text>
            </View>
          ) : null}
        </View>
      )}
      {chart.data.slice(0, 8).map((item, idx) => {
        const w1 = Math.max(4, Math.round((item.value / maxVal) * 100));
        const w2 =
          item.secondary_value != null
            ? Math.max(4, Math.round((item.secondary_value / maxVal) * 100))
            : null;
        return (
          <View key={`${item.label}-${idx}`} style={{ gap: 3 }}>
            <View style={styles.barHeader}>
              <Text style={styles.barLabel} numberOfLines={1}>
                {item.label}
              </Text>
              <Text style={styles.barAmt}>
                {formatCompact(item.value, currencySymbol)}
                {item.secondary_value != null
                  ? ` vs ${formatCompact(item.secondary_value, currencySymbol)}`
                  : ""}
              </Text>
            </View>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${w1}%`,
                    backgroundColor: item.color || colors.brand,
                  },
                ]}
              />
            </View>
            {w2 !== null && (
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    {
                      width: `${w2}%`,
                      backgroundColor: colors.indigo,
                    },
                  ]}
                />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

function LineChartView({
  chart,
  colors,
  styles,
  currencySymbol,
}: {
  chart: AiChartPayload;
  colors: AppThemeColors;
  styles: ReturnType<typeof createStyles>;
  currencySymbol: string;
}) {
  const items = chart.data.slice(-12);
  const width = 260;
  const height = 104;
  const padX = 12;
  const padY = 12;
  const hasSecondary = items.some((d) => d.secondary_value != null);
  const maxVal = Math.max(
    1,
    ...items.flatMap((d) => [d.value || 0, d.secondary_value || 0])
  );

  const toCoords = (vals: number[]) =>
    vals.map((v, i) => {
      const x =
        items.length === 1
          ? width / 2
          : padX + (i / (items.length - 1)) * (width - padX * 2);
      const y = height - padY - (v / maxVal) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

  const pts1 = toCoords(items.map((d) => d.value || 0)).join(" ");
  const pts2 = hasSecondary ? toCoords(items.map((d) => d.secondary_value || 0)).join(" ") : "";

  return (
    <View style={{ gap: 6 }}>
      <View style={styles.inlineLegend}>
        <View style={styles.legendChip}>
          <View style={[styles.dot, { backgroundColor: colors.brand }]} />
          <Text style={styles.legendMeta}>{chart.primary_label}</Text>
        </View>
        {hasSecondary && chart.secondary_label ? (
          <View style={styles.legendChip}>
            <View style={[styles.dot, { backgroundColor: colors.sage }]} />
            <Text style={styles.legendMeta}>{chart.secondary_label}</Text>
          </View>
        ) : null}
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke={colors.border} strokeWidth={1} />
        <Line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke={colors.divider} strokeWidth={1} />
        <Polyline fill="none" stroke={colors.brand} strokeWidth={2.5} points={pts1} />
        {pts2 ? <Polyline fill="none" stroke={colors.sage} strokeWidth={2.2} points={pts2} /> : null}
        {items.map((d, i) => {
          const x = items.length === 1 ? width / 2 : padX + (i / (items.length - 1)) * (width - padX * 2);
          const y = height - padY - ((d.value || 0) / maxVal) * (height - padY * 2);
          return <Circle key={i} cx={x} cy={y} r={3} fill={colors.brand} />;
        })}
      </Svg>

      <View style={styles.xLabelsRow}>
        {items.map((d, idx) => (
          <Text key={idx} style={styles.xLabel} numberOfLines={1}>
            {d.label.slice(0, 6)}
          </Text>
        ))}
      </View>
      <Text style={styles.scaleNote}>Peak: {formatCompact(maxVal, currencySymbol)}</Text>
    </View>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    card: {
      marginTop: 8,
      backgroundColor: colors.ivory,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      gap: 8,
    },
    title: { fontSize: 13, fontWeight: "800", color: colors.text },
    subtitle: { fontSize: 11, color: colors.textMuted, marginTop: -4 },
    pieWrap: { flexDirection: "row", alignItems: "center", gap: 12 },
    pieSvgBox: { width: 128, height: 128, alignItems: "center", justifyContent: "center" },
    pieCenter: { position: "absolute", alignItems: "center" },
    pieCenterLabel: { fontSize: 10, color: colors.textMuted, fontWeight: "600" },
    pieCenterVal: { fontSize: 13, color: colors.text, fontWeight: "800" },
    legendCol: { flex: 1, gap: 6 },
    legendRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    legendLabel: { flex: 1, fontSize: 11, fontWeight: "600", color: colors.text },
    legendVal: { fontSize: 11, fontWeight: "700", color: colors.textMuted },
    inlineLegend: { flexDirection: "row", gap: 12, flexWrap: "wrap" },
    legendChip: { flexDirection: "row", alignItems: "center", gap: 5 },
    legendMeta: { fontSize: 11, fontWeight: "600", color: colors.textMuted },
    barHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    barLabel: { fontSize: 11, fontWeight: "600", color: colors.text, flex: 1, marginRight: 8 },
    barAmt: { fontSize: 11, fontWeight: "700", color: colors.textMuted },
    barTrack: {
      height: 7,
      backgroundColor: colors.surfaceAlt,
      borderRadius: 99,
      overflow: "hidden",
    },
    barFill: { height: "100%", borderRadius: 99 },
    xLabelsRow: { flexDirection: "row", justifyContent: "space-between" },
    xLabel: { fontSize: 9, color: colors.textLight, fontWeight: "600", maxWidth: 40, textAlign: "center" },
    scaleNote: { fontSize: 10, color: colors.textLight, textAlign: "right" },
  });
