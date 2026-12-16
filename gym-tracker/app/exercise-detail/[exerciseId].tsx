import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LineChart } from "react-native-gifted-charts";
import { alignedChartSpacing, niceAxisRange } from "@/utils/chartScale";
import { db } from "@/backend/db";
import { useTheme } from "@/theme/ThemeContext";
import { useHeaderTop } from "@/utils/useHeaderTop";
import { useUnits, formatVolume } from "@/utils/units";
import { bestOneRepMax, estimateOneRepMax } from "@/utils/oneRepMax";
import CardioExerciseDetail from "@/components/CardioExerciseDetail";
import ExerciseAbout from "@/components/ExerciseAbout";
import { buildRepRecords } from "@/utils/repRecords";
import { workingSetNumber } from "@/utils/setNumbers";
import exercisesData from "@/assets/data/exercises.json";
import { mergeSameSession } from "@/utils/exerciseHistory";
import { availableRanges, pointsInRange, progressPoints, rangeChange, type ChartRange, type ProgressMetric, type ProgressPoint } from "@/utils/progressPoints";
import { goBack } from "@/utils/nav";

type HistorySet = {
  weight: number | null; reps: number | null; completed: boolean; is_warmup?: boolean | null;
  effort_level?: number | null;
  distance_meters?: number | null; duration_seconds?: number | null; pace_sec_per_km?: number | null;
};
type HistoryPoint = {
  session_id?: number | null;
  session_date: string;
  sets: HistorySet[];
};

type ChartMetric = "weight" | "e1rm" | "volume";

// session_date is a plain "YYYY-MM-DD". new Date("2026-10-28") parses as UTC
// midnight, which shows as the previous day anywhere west of London — so pin
// it to local noon before formatting.
function parseLocalDate(d: string) {
  return new Date(`${d.slice(0, 10)}T12:00:00`);
}

function maxWeight(sets: HistorySet[]) {
  return sets.reduce((m, s) => (s.weight != null && s.weight > m ? s.weight : m), 0);
}

// Total weight × reps for one session (the Volume chart, like Strong's).
function sessionVolume(sets: HistorySet[]) {
  return sets.reduce((sum, s) => (s.weight && s.reps ? sum + s.weight * s.reps : sum), 0);
}

// A reload or shared link loses the name param: fall back to the library's
// name, then to the id with underscores turned back into spaces.
function displayName(exerciseId: string | undefined, exerciseName: string | undefined) {
  if (exerciseName) return exerciseName;
  if (!exerciseId) return "";
  const lib = (exercisesData as { id: string; name?: string }[]).find((e) => e.id === exerciseId);
  return lib?.name ?? exerciseId.replace(/_/g, " ");
}

const Y_LABEL_WIDTH = 38;
const CHART_POINT_RADIUS = 5;

export default function ExerciseDetailScreen() {
  const headerTop = useHeaderTop();
  const { exerciseId, exerciseName, exerciseType } = useLocalSearchParams<{ exerciseId: string; exerciseName: string; exerciseType?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { toDisplay, label: unitLabel } = useUnits();
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed read looked exactly like an exercise never done ("No history yet").
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [pr, setPr] = useState<{ weight: number | null; volume: number | null }>({ weight: null, volume: null });
  // False offline or with workouts waiting to upload: history may then be a
  // cached copy without today's PR, which the stored record already has.
  const [historyCurrent, setHistoryCurrent] = useState(true);
  const [metric, setMetric] = useState<ChartMetric>("weight");
  const [range, setRange] = useState<ChartRange>("All");
  // Long histories scroll sideways; open on the newest sessions (like
  // Strong) instead of the oldest.
  const [chartBoxWidth, setChartBoxWidth] = useState(320);
  const chartWidth = Math.max(200, chartBoxWidth - Y_LABEL_WIDTH - 10);
  const chartSpacing = alignedChartSpacing(chartWidth + CHART_POINT_RADIUS);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const { data: userData } = await db.getUser();
        const userId = userData?.user?.id;
        if (!userId) { if (!cancelled) setLoadError("Sign in to see your history."); return; }

        const [histRes, prRes, current] = await Promise.all([
          db.getExerciseHistory(exerciseId, userId),
          db.getPersonalRecords(userId),
          db.historyIsCurrent().catch(() => false),
        ]);
        if (cancelled) return;
        if (histRes.error) {
          setLoadError((histRes.error as any)?.message ?? "Couldn't load this exercise's history.");
          return;
        }

        // One entry per workout, even when the exercise was done twice in it.
        const points = mergeSameSession((histRes.data ?? []) as HistoryPoint[])
          .filter((h) => h.sets.length > 0)
          .sort((a, b) => a.session_date.localeCompare(b.session_date));
        setHistory(points);

        const exercisePR = (prRes.data ?? []).find((r: any) => r.exercise_id === exerciseId && r.pr_type !== "cardio");
        setHistoryCurrent(current);
        if (exercisePR) setPr({ weight: exercisePR.max_weight, volume: exercisePR.max_volume });
      } catch (e: any) {
        if (!cancelled) setLoadError(e?.message ?? "Couldn't load this exercise's history.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [exerciseId, reloadKey]);

  // Best numbers from what the history actually shows. The PR table can lag
  // behind an edit (its rebuild waits while offline or uploading), and taking
  // the higher of the two kept a fixed 2250 lb typo on the tile while the
  // history below said 225. When history may be missing a workout that's
  // still uploading, the stored record can be ahead, so take the higher.
  const bests = useMemo(() => {
    const allSets = history.flatMap((h) => h.sets);
    if (history.length === 0) {
      return { weight: pr.weight || null, volume: pr.volume || null, e1rm: null };
    }
    const histWeight = maxWeight(allSets);
    const histVolume = history.reduce((m, h) => Math.max(m, sessionVolume(h.sets)), 0);
    const stored = historyCurrent ? { weight: 0, volume: 0 } : { weight: pr.weight ?? 0, volume: pr.volume ?? 0 };
    return {
      weight: Math.max(histWeight, stored.weight) || null,
      volume: Math.max(histVolume, stored.volume) || null,
      e1rm: bestOneRepMax(allSets),
    };
  }, [history, pr, historyCurrent]);

  // Range chips are offered from the workout dates, so they don't come and
  // go when switching metric.
  const ranges = useMemo(
    () => availableRanges(history.map((h) => ({ date: h.session_date.slice(0, 10) }))),
    [history],
  );
  const activeRange: ChartRange = ranges.includes(range) ? range : "All";
  const allPoints = useMemo(() => progressPoints(history, metric), [history, metric]);
  const points = useMemo(() => pointsInRange(allPoints, activeRange), [allPoints, activeRange]);
  const chartData = useMemo(() => points.map((p) => {
    const v = toDisplay(p.value) ?? p.value;
    return {
      value: v,
      label: parseLocalDate(p.date).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      dataPointText: metric === "volume" ? formatVolume(v) : String(Math.round(v)),
    };
  }), [points, metric, toDisplay]);

  // The point the readout above the chart describes: the tapped one, or the
  // newest (like Strong's chart, which opens on your latest session).
  const [focused, setFocused] = useState<number | null>(null);
  // Reset on a new history; the metric tabs reset it when tapped, so the
  // first render of a new metric never shows the old metric's point.
  useEffect(() => { setFocused(null); }, [history]);
  const readoutIndex = focused != null && focused < points.length ? focused : points.length - 1;

  const repRecords = useMemo(() => buildRepRecords(history), [history]);

  // Friendly axis numbers, zoomed to the data's range when it sits far
  // from zero, so going from 185 to 205 is visible.
  const axis = useMemo(() => niceAxisRange(chartData.map((d) => d.value)), [chartData]);

  // Cardio gets its own view (distance/time/pace). Detect it from the data too,
  // for entry points that don't pass the type.
  const isCardio = useMemo(() => {
    if (exerciseType) return exerciseType === "cardio";
    const sets = history.flatMap((h) => h.sets);
    return sets.length > 0
      && sets.some((s) => (s.distance_meters ?? 0) > 0 || (s.duration_seconds ?? 0) > 0)
      && !sets.some((s) => (s.weight ?? 0) > 0 || (s.reps ?? 0) > 0);
  }, [exerciseType, history]);

  const hasBests = bests.weight != null || bests.volume != null || bests.e1rm != null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Header */}
      <View style={{
        flexDirection: "row", alignItems: "center", paddingTop: headerTop,
        paddingHorizontal: 16, paddingBottom: 14,
        borderBottomWidth: 1, borderBottomColor: colors.border,
        backgroundColor: colors.headerBackground,
      }}>
        <Pressable style={{ width: 40 }} onPress={() => goBack(router)} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
        </Pressable>
        <Text style={{ flex: 1, fontSize: 17, fontWeight: "700", color: colors.text, textAlign: "center" }} numberOfLines={1}>
          {displayName(exerciseId, exerciseName)}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : loadError ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 8 }}>
          <Ionicons name="cloud-offline-outline" size={40} color={colors.textTertiary} />
          <Text style={{ color: colors.text, fontSize: 17, fontWeight: "700" }}>Couldn&apos;t load history</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: "center" }}>{loadError}</Text>
          <Pressable
            onPress={() => setReloadKey((k) => k + 1)}
            style={({ pressed }) => [{ marginTop: 10, backgroundColor: colors.primary, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 10 }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
          >
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>Try Again</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {isCardio ? <CardioExerciseDetail history={history} /> : <>
          {/* Personal bests */}
          {hasBests ? (
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 20 }}>
              {bests.weight != null && (
                <StatTile
                  value={`${toDisplay(bests.weight)}`}
                  label={`Best Weight (${unitLabel})`}
                  color={colors.primary}
                  bg={colors.primaryLight}
                  labelColor={colors.textSecondary}
                />
              )}
              {bests.e1rm != null && (
                <StatTile
                  value={`${Math.round(toDisplay(bests.e1rm) ?? bests.e1rm)}`}
                  label={`Est. 1RM (${unitLabel})`}
                  color={colors.warning}
                  bg={colors.warningLight}
                  labelColor={colors.textSecondary}
                />
              )}
              {bests.volume != null && (
                <StatTile
                  value={formatVolume(toDisplay(bests.volume))}
                  label={`Best Volume (${unitLabel})`}
                  color={colors.success}
                  bg={colors.successLight}
                  labelColor={colors.textSecondary}
                />
              )}
            </View>
          ) : null}

          {/* Chart */}
          {history.length >= 2 ? (
            <View style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 20 }}>
              <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
                <Text style={{ flex: 1, fontSize: 15, fontWeight: "700", color: colors.text }}>
                  Progress ({unitLabel})
                </Text>
                <View style={{ flexDirection: "row", backgroundColor: colors.surfaceSecondary, borderRadius: 8, padding: 2 }}>
                  {([["weight", "Weight"], ["e1rm", "Est. 1RM"], ["volume", "Volume"]] as const).map(([key, label]) => (
                    <Pressable
                      key={key}
                      onPress={() => { setFocused(null); setMetric(key); }}
                      style={{
                        paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6,
                        backgroundColor: metric === key ? colors.primary : "transparent",
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: metric === key }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "700", color: metric === key ? "#fff" : colors.textSecondary }}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              {chartData.length >= 2 ? (
                <ChartReadout
                  point={points[readoutIndex]}
                  previous={readoutIndex > 0 ? points[readoutIndex - 1] : undefined}
                  metric={metric}
                  isLatest={readoutIndex === points.length - 1}
                />
              ) : null}
              {chartData.length >= 2 ? (
                // The chart scrolls itself, so the y-axis stays put. It was
                // inside a horizontal ScrollView that opened scrolled to the
                // newest session, which pushed the axis labels off screen.
                <View onLayout={(e) => setChartBoxWidth(e.nativeEvent.layout.width)}>
                  <LineChart
                    key={`${metric}-${activeRange}`}
                    data={chartData}
                    width={chartWidth}
                    yAxisLabelWidth={Y_LABEL_WIDTH}
                    scrollToEnd
                    // Spacing is fitted to the width so the window opens
                    // with its left edge between two dates, not mid-label.
                    endSpacing={chartSpacing.endSpacing}
                    height={180}
                    color={colors.primary}
                    dataPointsColor={colors.primary}
                    dataPointsRadius={CHART_POINT_RADIUS}
                    thickness={2.5}
                    startFillColor={colors.primary}
                    startOpacity={0.25}
                    endFillColor={colors.surface}
                    endOpacity={0}
                    areaChart
                    curved
                    xAxisColor={colors.border}
                    yAxisColor={colors.border}
                    yAxisTextStyle={{ color: colors.textSecondary, fontSize: 11 }}
                    xAxisLabelTextStyle={{ color: colors.textSecondary, fontSize: 10 }}
                    textColor={colors.textSecondary}
                    textFontSize={10}
                    textShiftY={-6}
                    textShiftX={-6}
                    maxValue={axis.span}
                    yAxisOffset={axis.offset}
                    noOfSections={4}
                    rulesColor={colors.border}
                    rulesType="dashed"
                    spacing={chartSpacing.spacing}
                    // Tap a point to see that workout above the chart.
                    focusEnabled
                    onFocus={(_item: unknown, index: number) => setFocused(index)}
                    showStripOnFocus
                    stripColor={colors.primary}
                    stripOpacity={0.35}
                    stripWidth={1}
                    focusedDataPointColor={colors.primary}
                    focusedDataPointRadius={7}
                    unFocusOnPressOut={false}
                    initialSpacing={20}
                  />
                </View>
              ) : (
                <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: "center", paddingVertical: 24 }}>
                  {allPoints.length >= 2
                    ? `Fewer than 2 workouts in the last ${RANGE_WORDS[activeRange]}. Try a longer range.`
                    : metric === "e1rm"
                    ? "Log sets of 1–12 reps to estimate your 1RM."
                    : "Not enough weighted sets to chart yet."}
                </Text>
              )}
              {ranges.length > 1 ? (
                <RangeBar
                  ranges={ranges}
                  active={activeRange}
                  onChange={(r) => { setFocused(null); setRange(r); }}
                  change={rangeChange(points)}
                  metric={metric}
                />
              ) : null}
            </View>
          ) : history.length === 1 ? (
            <View style={{ backgroundColor: colors.surface, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: colors.border, alignItems: "center", marginBottom: 20 }}>
              <Ionicons name="trending-up-outline" size={22} color={colors.textTertiary} />
              <Text style={{ color: colors.textSecondary, fontSize: 14, marginTop: 6, textAlign: "center" }}>
                Log this exercise in one more workout to see your progress chart
              </Text>
            </View>
          ) : null}

          {/* Rep records: heaviest weight per rep count */}
          {repRecords.length > 0 && (
            <View style={{ backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, marginBottom: 20, overflow: "hidden" }}>
              <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 }}>
                <Ionicons name="trophy-outline" size={16} color={colors.warning} style={{ marginRight: 6 }} />
                <Text style={{ flex: 1, fontSize: 15, fontWeight: "700", color: colors.text }}>Rep Records</Text>
                <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textTertiary, letterSpacing: 0.4 }}>EST. 1RM</Text>
              </View>
              {repRecords.map((r, i) => {
                const e1rm = estimateOneRepMax(r.weight, r.reps);
                return (
                  <View
                    key={r.reps}
                    style={{
                      flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10,
                      borderTopWidth: i === 0 ? 1 : 0, borderBottomWidth: i === repRecords.length - 1 ? 0 : 1,
                      borderColor: colors.border,
                    }}
                    accessibilityLabel={`${r.reps} rep${r.reps === 1 ? "" : "s"}: ${toDisplay(r.weight)} ${unitLabel}`}
                  >
                    <Text style={{ width: 64, fontSize: 13, fontWeight: "700", color: colors.textSecondary }}>
                      {r.reps} rep{r.reps === 1 ? "" : "s"}
                    </Text>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: "700", color: colors.text }}>
                        {toDisplay(r.weight)} {unitLabel}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textTertiary, marginTop: 1 }}>
                        {parseLocalDate(r.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary }}>
                      {e1rm != null ? `${Math.round(toDisplay(e1rm) ?? e1rm)} ${unitLabel}` : "—"}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {/* Session History List */}
          <Text style={{ fontSize: 16, fontWeight: "700", color: colors.text, marginBottom: 12 }}>Session History</Text>
          {history.length === 0 ? (
            <View style={{ alignItems: "center", paddingVertical: 32, gap: 8 }}>
              <Ionicons name="barbell-outline" size={36} color={colors.textTertiary} />
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: "600" }}>No history yet</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: "center" }}>
                Completed sets of this exercise will show up here.
              </Text>
            </View>
          ) : (
            [...history].reverse().map((h, i) => {
              const maxW = maxWeight(h.sets);
              const totalVol = h.sets.reduce((sum, s) => s.weight && s.reps ? sum + s.weight * s.reps : sum, 0);
              const e1rm = bestOneRepMax(h.sets);
              let bestIdx = -1;
              let bestE = -1;
              h.sets.forEach((s, si) => {
                const e = s.is_warmup ? null : estimateOneRepMax(s.weight, s.reps);
                if (e != null && e > bestE) { bestE = e; bestIdx = si; }
              });
              return (
                <View key={`${h.session_date}-${i}`} style={{ backgroundColor: colors.surface, borderRadius: 10, padding: 14, borderWidth: 1, borderColor: colors.border, marginBottom: 10 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 8 }}>
                    <Text style={{ fontWeight: "700", color: colors.text }}>
                      {parseLocalDate(h.session_date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                    </Text>
                    <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                      {h.sets.length} set{h.sets.length !== 1 ? "s" : ""}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 4 }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                      Best: <Text style={{ fontWeight: "700", color: colors.primary }}>{toDisplay(maxW) ?? maxW} {unitLabel}</Text>
                    </Text>
                    {e1rm != null && (
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                        1RM: <Text style={{ fontWeight: "700", color: colors.text }}>{Math.round(toDisplay(e1rm) ?? e1rm)} {unitLabel}</Text>
                      </Text>
                    )}
                    <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                      Vol: <Text style={{ fontWeight: "700", color: colors.text }}>{formatVolume(toDisplay(totalVol))} {unitLabel}</Text>
                    </Text>
                  </View>
                  <View style={{ marginTop: 8, gap: 3 }}>
                    {h.sets.map((s, si) => (
                      <Text key={si} style={{ fontSize: 12, color: si === bestIdx ? colors.text : colors.textTertiary, fontWeight: si === bestIdx ? "600" : "400" }}>
                        {s.is_warmup ? "W" : `Set ${workingSetNumber(h.sets, si)}`}: {s.weight ? `${toDisplay(s.weight)} ${unitLabel}` : "Bodyweight"} × {s.reps ?? "—"} {s.reps === 1 ? "rep" : "reps"}
                        {s.effort_level != null ? ` @${s.effort_level}` : ""}
                        {si === bestIdx && h.sets.length > 1 ? "  ★" : ""}
                      </Text>
                    ))}
                  </View>
                </View>
              );
            })
          )}
          </>}
          <ExerciseAbout exerciseId={exerciseId} />
        </ScrollView>
      )}
    </View>
  );
}

function StatTile({ value, label, color, bg, labelColor }: { value: string; label: string; color: string; bg: string; labelColor: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: bg, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 8, alignItems: "center" }}>
      <Text style={{ fontSize: 20, fontWeight: "800", color }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={{ fontSize: 11, fontWeight: "600", color: labelColor, marginTop: 2, textAlign: "center" }} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

// "Thu, Nov 26" this year, "Thu, Nov 26, 2025" before.
function readoutDate(date: string) {
  const d = parseLocalDate(date);
  return d.toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric",
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  });
}

const RANGE_WORDS: Record<ChartRange, string> = { "3M": "3 months", "6M": "6 months", "1Y": "year", All: "" };

// Range chips under the chart (like Hevy's 3 months / year / all time), with
// the change across the range on the left: "▲ 20 lbs in 3 months".
function RangeBar({ ranges, active, onChange, change, metric }: {
  ranges: ChartRange[];
  active: ChartRange;
  onChange: (r: ChartRange) => void;
  change: number | null;
  metric: ProgressMetric;
}) {
  const { colors } = useTheme();
  const { toDisplay, label: unit } = useUnits();
  let changeText: string | null = null;
  if (change != null) {
    const raw = toDisplay(Math.abs(change)) ?? Math.abs(change);
    const amount = metric === "volume" ? formatVolume(raw) : String(Math.round(raw * 10) / 10);
    const span = active === "All" ? "all time" : active === "1Y" ? "in a year" : `in ${RANGE_WORDS[active]}`;
    changeText = Math.round(raw * 10) === 0
      ? `No change ${active === "All" ? "overall" : span}`
      : `${change > 0 ? "▲" : "▼"} ${amount} ${unit} ${span}`;
  }
  const up = change != null && change > 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", marginTop: 12, gap: 8 }}>
      <Text
        style={{ flex: 1, fontSize: 12, fontWeight: "700", color: up ? colors.success : colors.textSecondary }}
        numberOfLines={1}
      >
        {changeText ?? ""}
      </Text>
      <View style={{ flexDirection: "row", backgroundColor: colors.surfaceSecondary, borderRadius: 8, padding: 2 }}>
        {ranges.map((r) => (
          <Pressable
            key={r}
            onPress={() => onChange(r)}
            hitSlop={4}
            style={{
              paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6,
              backgroundColor: active === r ? colors.surface : "transparent",
            }}
            accessibilityRole="button"
            accessibilityLabel={r === "All" ? "All time" : `Last ${RANGE_WORDS[r]}`}
            accessibilityState={{ selected: active === r }}
          >
            <Text style={{ fontSize: 12, fontWeight: "700", color: active === r ? colors.text : colors.textSecondary }}>
              {r}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// The workout behind the tapped (or newest) chart point: its value, the set
// that produced it and the change from the workout before.
function ChartReadout({ point, previous, metric, isLatest }: {
  point: ProgressPoint | undefined;
  previous: ProgressPoint | undefined;
  metric: ProgressMetric;
  isLatest: boolean;
}) {
  const { colors } = useTheme();
  const { toDisplay, label: unit } = useUnits();
  if (!point) return null;
  const shown = (v: number) => toDisplay(v) ?? v;
  // Est. 1RM is whole numbers everywhere else on this screen.
  const charted = (v: number) => (metric === "e1rm" ? Math.round(shown(v)) : shown(v));
  const value = charted(point.value);
  const valueText = metric === "volume" ? formatVolume(value) : String(Math.round(value * 10) / 10);
  const detail = metric === "volume"
    ? `${point.sets} set${point.sets === 1 ? "" : "s"} · ${point.reps} reps`
    : point.set
    ? `${metric === "e1rm" ? "From" : "Top set"} ${shown(point.set.weight)} ${unit}${point.set.reps != null ? ` × ${point.set.reps}` : ""}`
    : "";
  const diff = previous ? Math.round((value - charted(previous.value)) * 10) / 10 : null;
  const diffText = diff == null ? null
    : diff === 0 ? "Same as last time"
    : `${diff > 0 ? "▲" : "▼"} ${metric === "volume" ? formatVolume(Math.abs(diff)) : Math.abs(diff)} ${unit}`;
  const label = metric === "weight" ? "Best weight" : metric === "e1rm" ? "Est. 1RM" : "Volume";
  return (
    <View
      style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: 10 }}
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${readoutDate(point.date)}. ${label} ${valueText} ${unit}. ${detail}. ${diffText ?? ""}`}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: colors.textSecondary }}>
          {isLatest ? "Latest · " : ""}{readoutDate(point.date)}
        </Text>
        <Text style={{ fontSize: 22, fontWeight: "800", color: colors.text, marginTop: 2 }}>
          {valueText}{" "}
          <Text style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary }}>{unit}</Text>
        </Text>
        {detail ? (
          <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 1 }}>{detail}</Text>
        ) : null}
      </View>
      {diffText ? (
        <View style={{
          paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8,
          backgroundColor: diff! > 0 ? colors.successLight : colors.surfaceSecondary,
        }}>
          <Text style={{ fontSize: 12, fontWeight: "700", color: diff! > 0 ? colors.success : colors.textSecondary }}>
            {diffText}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
