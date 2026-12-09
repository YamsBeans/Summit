import { computePace } from "./cardioUtils";

export type CardioStats = {
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  totalCardioSessions: number;
  longestRunMeters: number;
  fastestPaceSecPerKm: number | null;
};

type Ex = { session_exercise_id: number; exercise_type?: string | null };
type Set = {
  completed?: boolean | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  pace_sec_per_km?: number | null;
};

/**
 * Profile's Cardio Summary, from the history Profile already loaded. It used
 * a separate request that wasn't cached, so offline (or on a bad connection)
 * the card vanished or showed only this device's offline workouts, while the
 * history cards right below still showed the runs.
 * Same rules as history: `completed = null` counts as done; a set needs a
 * distance or a time.
 */
export function computeCardioStats(
  sessions: { session_id: number }[],
  exercisesBySession: Record<number, Ex[]>,
  setsByExercise: Record<number, Set[]>,
): CardioStats {
  let totalDistanceMeters = 0;
  let totalDurationSeconds = 0;
  let longestRunMeters = 0;
  let fastestPaceSecPerKm: number | null = null;
  let totalCardioSessions = 0;
  for (const s of sessions) {
    let hadCardio = false;
    for (const ex of exercisesBySession[s.session_id] ?? []) {
      if (ex.exercise_type !== "cardio") continue;
      for (const set of setsByExercise[ex.session_exercise_id] ?? []) {
        if (set.completed === false) continue;
        const dist = set.distance_meters ?? 0;
        const dur = set.duration_seconds ?? 0;
        if (!(dist > 0) && !(dur > 0)) continue;
        hadCardio = true;
        totalDistanceMeters += dist;
        totalDurationSeconds += dur;
        if (dist > longestRunMeters) longestRunMeters = dist;
        const pace = set.pace_sec_per_km && set.pace_sec_per_km > 0
          ? set.pace_sec_per_km
          : dist > 0 && dur > 0 ? computePace(dist, dur) : null;
        if (pace != null && (fastestPaceSecPerKm == null || pace < fastestPaceSecPerKm)) fastestPaceSecPerKm = pace;
      }
    }
    if (hadCardio) totalCardioSessions++;
  }
  return { totalDistanceMeters, totalDurationSeconds, totalCardioSessions, longestRunMeters, fastestPaceSecPerKm };
}
