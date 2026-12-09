import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { BarChart } from "react-native-gifted-charts";
import { useTheme } from "@/theme/ThemeContext";
import { useUnits } from "@/utils/units";
import { SessionWithMeta } from "./WorkoutHistoryList";
import { sessionDurationMins } from "@/utils/duration";
import { niceAxisMax } from "@/utils/chartScale";
import { ACTIVITY_RANGES, activityBuckets, bucketKeyFor, rangeWords, showsLabel, type ActivityRange } from "@/utils/chartBuckets";

// ─── Types ────────────────────────────────────────────────────────────────────

type Metric = "reps" | "volume" | "duration";

const Y_AXIS_LABEL_WIDTH = 38;
// Axis labels are wider than a bar ("Sep 20"), so they're drawn this wide.
const LABEL_WIDTH = 44;

function durationMinutes(session: SessionWithMeta): number {
  return sessionDurationMins(session.session_date, session.start_time, session.end_time) ?? 0;
}


// ─── Component ────────────────────────────────────────────────────────────────

type Props = { sessions: SessionWithMeta[] };

export default function WorkoutChart({ sessions }: Props) {
  const { colors } = useTheme();
  const { toDisplay, label: unitLabel } = useUnits();
  const { width: screenWidth } = useWindowDimensions();

  const [metric, setMetric] = useState<Metric>("reps");
  const [range, setRange] = useState<ActivityRange>("3M");
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  // Clear selection whenever metric or range changes
  useEffect(() => { setSelectedIndex(null); }, [metric, range]);

  const buckets = useMemo(() => activityBuckets(range), [range]);
  const numBars = buckets.length;

  const chartBodyWidth = Math.max(100, screenWidth - 32 - 32 - Y_AXIS_LABEL_WIDTH);
  // 26 weekly bars need tighter gaps than 13 to stay readable.
  const barSpacing = numBars > 13 ? 2 : 4;
  // A label centred under the first or last bar sticks out past it by about
  // half a label; leave that much room at both ends so it isn't clipped.
  // (Solved for the bar width the gutter itself leaves room for.)
  const roughBarWidth = (chartBodyWidth - numBars * barSpacing) / numBars;
  const edgeGutter = Math.max(0, Math.ceil(LABEL_WIDTH / 2 - roughBarWidth / 2) + 2);
  const barWidth = Math.max(
    1,
    Math.floor((chartBodyWidth - 2 * edgeGutter - numBars * barSpacing) / numBars)
  );
  // gifted-charts starts a label at the bar's left edge, so a label wider
  // than its bar sat ~half a label to the right of it. Shift it back.
  const labelShift = (barWidth - LABEL_WIDTH) / 2;

  const { barData, periodTotal } = useMemo(() => {
    const totals = new Map<string, number>();
    for (const s of sessions) {
      let val = 0;
      if (metric === "reps") val = s.totalReps;
      else if (metric === "volume") val = toDisplay(s.totalVolume) ?? s.totalVolume;
      else val = durationMinutes(s);
      const key = bucketKeyFor(s.session_date, range);
      totals.set(key, (totals.get(key) ?? 0) + val);
    }

    let total = 0;
    const barData = buckets.map((b, i) => {
      const value = Math.round(totals.get(b.key) ?? 0);
      total += value;
      return {
        value,
        // Count back from the newest bar, so it's always labelled.
        label: showsLabel(range, i, buckets.length) ? b.label : "",
        // Labels default to the bar's width, which truncated them to "Au…".
        labelWidth: LABEL_WIDTH,
        labelTextStyle: { color: colors.textSecondary, fontSize: 9, transform: [{ translateX: labelShift }] },
        // frontColor updated after selectedIndex is known — patched below
        frontColor: value > 0 ? colors.primary : colors.surfaceSecondary,
        onPress: () => {
          setSelectedIndex((prev) => (prev === i ? null : i));
        },
      };
    });

    return { barData, periodTotal: total };
  }, [sessions, metric, range, buckets, colors, toDisplay, labelShift]);

  // Apply selection-aware colors without rerunning the full memo
  const coloredBarData = barData.map((item, i) => {
    let frontColor: string;
    if (selectedIndex === null) {
      frontColor = item.value > 0 ? colors.primary : colors.surfaceSecondary;
    } else if (i === selectedIndex) {
      frontColor = colors.primary;
    } else {
      frontColor = item.value > 0 ? colors.primaryLight : colors.surfaceSecondary;
    }
    return { ...item, frontColor };
  });

  const maxValue = niceAxisMax(Math.max(...barData.map((d) => d.value), 0));

  const metricLabels: Record<Metric, string> = {
    reps: "Reps",
    volume: `Vol (${unitLabel})`,
    duration: "Min",
  };

  // Header display: selected bar value vs. period total
  const displayValue =
    selectedIndex !== null ? barData[selectedIndex]?.value ?? 0 : periodTotal;

  const displayValueStr =
    metric === "volume"
      ? displayValue.toLocaleString(undefined, { maximumFractionDigits: 0 })
      : displayValue.toLocaleString();

  // "last 6 months · avg 3,200 / week", over every bar in the range.
  const per = range === "1Y" ? "month" : "week";
  const avg = numBars > 0 ? Math.round(periodTotal / numBars) : 0;
  const displayLabel =
    selectedIndex !== null
      ? buckets[selectedIndex]?.title ?? ""
      : `${rangeWords(range)}${avg > 0 ? ` · avg ${avg.toLocaleString()} / ${per}` : ""}`;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]}>
      {/* ── Header: summary + range pills ── */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={[styles.totalValue, { color: colors.text }]}>
            {displayValueStr}{" "}
            <Text style={[styles.totalUnit, { color: colors.textSecondary }]}>
              {metricLabels[metric]}
            </Text>
          </Text>
          <Text style={[styles.periodLabel, { color: colors.textSecondary }]}>
            {displayLabel}
          </Text>
        </View>

        <View style={[styles.rangePills, { backgroundColor: colors.surfaceSecondary }]}>
          {ACTIVITY_RANGES.map((r) => (
            <Pressable
              key={r}
              onPress={() => setRange(r)}
              style={[styles.rangePill, range === r && { backgroundColor: colors.primary }]}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={rangeWords(r)}
              accessibilityState={{ selected: range === r }}
            >
              <Text
                style={[
                  styles.rangePillText,
                  { color: range === r ? "#fff" : colors.textSecondary },
                ]}
              >
                {r}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* ── Bar chart ── */}
      <BarChart
        data={coloredBarData}
        width={chartBodyWidth}
        barWidth={barWidth}
        spacing={barSpacing}
        initialSpacing={edgeGutter}
        endSpacing={edgeGutter}
        roundedTop
        maxValue={maxValue}
        noOfSections={4}
        yAxisColor="transparent"
        xAxisColor={colors.border}
        yAxisTextStyle={{ color: colors.textSecondary, fontSize: 9 }}
        xAxisLabelTextStyle={{ color: colors.textSecondary, fontSize: 9 }}
        rulesColor={colors.border}
        hideRules={false}
        yAxisLabelWidth={Y_AXIS_LABEL_WIDTH}
        isAnimated
      />

      {/* ── Metric selector ── */}
      <View style={styles.metricRow}>
        {(["duration", "volume", "reps"] as Metric[]).map((m) => (
          <Pressable
            key={m}
            onPress={() => setMetric(m)}
            accessibilityRole="button"
            accessibilityState={{ selected: metric === m }}
            style={[
              styles.metricPill,
              { borderColor: colors.border },
              metric === m && { backgroundColor: colors.primary, borderColor: colors.primary },
            ]}
          >
            <Text
              style={[
                styles.metricPillText,
                { color: metric === m ? "#fff" : colors.textSecondary },
              ]}
            >
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  totalValue: { fontSize: 22, fontWeight: "800" },
  totalUnit: { fontSize: 14, fontWeight: "500" },
  periodLabel: { fontSize: 12, marginTop: 2 },
  rangePills: {
    flexDirection: "row",
    borderRadius: 8,
    padding: 3,
    gap: 2,
  },
  rangePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  rangePillText: { fontSize: 11, fontWeight: "600" },
  metricRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    marginTop: 16,
  },
  metricPill: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  metricPillText: { fontSize: 13, fontWeight: "600" },
});