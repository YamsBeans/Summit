import { estimateOneRepMax } from "./oneRepMax";

export type ProgressMetric = "weight" | "e1rm" | "volume";

type PSet = { weight: number | null; reps: number | null; is_warmup?: boolean | null };

export type ProgressPoint = {
  /** YYYY-MM-DD */
  date: string;
  /** The charted value, in stored units (lbs). */
  value: number;
  /** The set behind a Weight or Est. 1RM point (stored weight). */
  set: { weight: number; reps: number | null } | null;
  /** Sets and reps behind a Volume point (all sets, like the volume). */
  sets: number;
  reps: number;
};

/**
 * One point per workout for the exercise progress chart, with the set that
 * produced it, so tapping a point can say "Nov 26 · 235 × 5" (like Strong).
 * Workouts with nothing to chart for the metric are left out.
 * - weight: the heaviest set (ties: the one with more reps)
 * - e1rm: the working set with the best estimated 1RM
 * - volume: weight × reps over all sets
 */
export function progressPoints(history: { session_date: string; sets: PSet[] }[], metric: ProgressMetric): ProgressPoint[] {
  const out: ProgressPoint[] = [];
  for (const h of history) {
    const working = h.sets.filter((s) => !s.is_warmup);
    let value = 0;
    let set: ProgressPoint["set"] = null;
    if (metric === "weight") {
      for (const s of h.sets) {
        if (s.weight == null || !(s.weight > 0)) continue;
        if (!set || s.weight > set.weight || (s.weight === set.weight && (s.reps ?? 0) > (set.reps ?? 0))) {
          set = { weight: s.weight, reps: s.reps ?? null };
        }
      }
      value = set?.weight ?? 0;
    } else if (metric === "e1rm") {
      for (const s of working) {
        const e = estimateOneRepMax(s.weight, s.reps);
        if (e != null && e > value) { value = e; set = { weight: s.weight!, reps: s.reps }; }
      }
    } else {
      value = h.sets.reduce((sum, s) => (s.weight && s.reps ? sum + s.weight * s.reps : sum), 0);
    }
    if (!(value > 0)) continue;
    out.push({
      date: h.session_date.slice(0, 10),
      value,
      set,
      // Counted over the same sets as the volume, warm-ups included.
      sets: h.sets.length,
      reps: h.sets.reduce((n, s) => n + (s.reps ?? 0), 0),
    });
  }
  return out;
}

// ─── Time range (like Hevy's "Last 3 months / Year / All time") ──────────────

export type ChartRange = "3M" | "6M" | "1Y" | "All";
export const CHART_RANGES: ChartRange[] = ["3M", "6M", "1Y", "All"];
const RANGE_MONTHS: Record<Exclude<ChartRange, "All">, number> = { "3M": 3, "6M": 6, "1Y": 12 };

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** First date (YYYY-MM-DD, local) inside the range, or null for All. */
export function rangeStart(range: ChartRange, today: Date = new Date()): string | null {
  if (range === "All") return null;
  const d = new Date(today.getFullYear(), today.getMonth() - RANGE_MONTHS[range], today.getDate());
  // Mar 31 minus 1 month rolls over to Mar 3; clamp to the month's last day.
  if (d.getDate() !== today.getDate()) d.setDate(0);
  return ymd(d);
}

export function pointsInRange<T extends { date: string }>(points: T[], range: ChartRange, today?: Date): T[] {
  const start = rangeStart(range, today);
  return start == null ? points : points.filter((p) => p.date >= start);
}

/**
 * Ranges worth offering: each one that hides at least one older point, plus
 * All. A history that fits in 3 months gets no chips at all (just All).
 */
export function availableRanges(points: { date: string }[], today?: Date): ChartRange[] {
  if (points.length === 0) return ["All"];
  const oldest = points.reduce((m, p) => (p.date < m ? p.date : m), points[0].date);
  const out = CHART_RANGES.filter((r) => {
    const start = rangeStart(r, today);
    return start == null || oldest < start;
  });
  return out;
}

/** Change from the first to the last point, for "▲ 20 lbs in 3 months". */
export function rangeChange(points: { value: number }[]): number | null {
  if (points.length < 2) return null;
  return points[points.length - 1].value - points[0].value;
}
