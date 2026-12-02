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
