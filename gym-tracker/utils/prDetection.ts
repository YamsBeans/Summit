export type PRResult = {
  exerciseId: string;
  exerciseName: string;
  type: "weight" | "volume" | "both";
  newMax: number;
};

export type CardioPRResult = {
  exerciseId: string;
  exerciseName: string;
  bestDistanceMeters?: number;
  bestPaceSecPerKm?: number;
  bestDurationSeconds?: number;
};

type CurrentSet = {
  weight: number | null;
  reps: number | null;
  completed: boolean;
};

type PreviousRecord = {
  exercise_id: string;
  max_weight: number | null;
  max_volume: number | null;
  pr_type?: string | null;
};

/**
 * Detect cardio PRs for a single exercise in the just-finished session.
 * Returns a CardioPRResult with only the fields that improved, or null if no improvement.
 */
export function detectCardioPRs(
  exercise: { exercise_id: string; exercise_name: string },
  sets: Array<{ distance_meters?: number | null; duration_seconds?: number | null; pace_sec_per_km?: number | null; completed?: boolean }>,
  existingPR: { best_distance_meters?: number | null; best_pace_sec_per_km?: number | null; best_duration_seconds?: number | null } | null
): CardioPRResult | null {
  const completedSets = sets.filter((s) => s.completed !== false);
  if (completedSets.length === 0) return null;

  const maxDist = completedSets.reduce((m, s) => (s.distance_meters != null && s.distance_meters > m ? s.distance_meters : m), 0);
  const maxDur = completedSets.reduce((m, s) => (s.duration_seconds != null && s.duration_seconds > m ? s.duration_seconds : m), 0);
  const minPace = completedSets.reduce((m: number | null, s) => {
    const p = s.pace_sec_per_km;
    if (p == null || p <= 0) return m;
    return m === null || p < m ? p : m;
  }, null);

  const prevDist = existingPR?.best_distance_meters ?? 0;
  const prevDur = existingPR?.best_duration_seconds ?? 0;
  const prevPace = existingPR?.best_pace_sec_per_km ?? null;

  const distPR = maxDist > 0 && maxDist > prevDist;
  const durPR = maxDur > 0 && maxDur > prevDur;
  const pacePR = minPace != null && (prevPace === null || minPace < prevPace);

  if (!distPR && !durPR && !pacePR) return null;

  return {
    exerciseId: exercise.exercise_id,
    exerciseName: exercise.exercise_name,
    ...(distPR && { bestDistanceMeters: maxDist }),
    ...(pacePR && { bestPaceSecPerKm: minPace! }),
    ...(durPR && { bestDurationSeconds: maxDur }),
  };
}

/**
 * Merge every instance of the same exercise in a session into one entry so
 * an exercise logged twice (e.g. Bench early and again at the end) is judged
 * and saved once, on all of its sets.
 */
export function groupSetsByExercise<E extends { session_exercise_id: number; exercise_id: string }, S>(
  exercises: E[],
  exerciseSets: Record<number, S[]>,
): { exercise: E; sets: S[] }[] {
  const groups = new Map<string, { exercise: E; sets: S[] }>();
  for (const ex of exercises) {
    const sets = exerciseSets[ex.session_exercise_id] ?? [];
    const g = groups.get(ex.exercise_id);
    if (g) g.sets.push(...sets);
    else groups.set(ex.exercise_id, { exercise: ex, sets: [...sets] });
  }
  return [...groups.values()];
}

export function detectPRs(
  exercises: Array<{ session_exercise_id: number; exercise_id: string; exercise_name: string }>,
  exerciseSets: Record<number, CurrentSet[]>,
  previousRecords: PreviousRecord[]
): PRResult[] {
  const results: PRResult[] = [];
  // Cardio records share exercise ids' table; never compare strength sets to them.
  const prevMap = new Map(
    previousRecords.filter((r) => r.pr_type !== "cardio").map((r) => [r.exercise_id, r])
  );

  for (const { exercise: ex, sets: allSets } of groupSetsByExercise(exercises, exerciseSets)) {
    const sets = allSets.filter((s) => s.completed);
    if (sets.length === 0) continue;

    const maxWeight = sets.reduce((m, s) => (s.weight != null && s.weight > m ? s.weight : m), 0);
    const totalVolume = sets.reduce((sum, s) => {
      if (s.weight != null && s.reps != null) return sum + s.weight * s.reps;
      return sum;
    }, 0);

    const prev = prevMap.get(ex.exercise_id);
    const prevWeight = prev?.max_weight ?? 0;
    const prevVolume = prev?.max_volume ?? 0;

    const weightPR = maxWeight > prevWeight;
    const volumePR = totalVolume > prevVolume;

    if (weightPR || volumePR) {
      results.push({
        exerciseId: ex.exercise_id,
        exerciseName: ex.exercise_name,
        type: weightPR && volumePR ? "both" : weightPR ? "weight" : "volume",
        newMax: weightPR ? maxWeight : totalVolume,
      });
    }
  }

  return results;
}

/**
 * The record to store after a strength PR: the better of the previous record
 * and this session for each field. Writing this session's numbers directly
 * would let a volume PR on a light day overwrite the all-time heaviest lift.
 */
export function mergeStrengthRecord(
  sets: CurrentSet[],
  prev: { max_weight: number | null; max_volume: number | null } | null | undefined
): { max_weight: number | null; max_volume: number | null } {
  const done = sets.filter((s) => s.completed);
  const maxW = done.reduce((m, s) => (s.weight != null && s.weight > m ? s.weight : m), 0);
  const vol = done.reduce((sum, s) => (s.weight != null && s.reps != null ? sum + s.weight * s.reps : sum), 0);
  const bestW = Math.max(maxW, prev?.max_weight ?? 0);
  const bestVol = Math.max(vol, prev?.max_volume ?? 0);
  return { max_weight: bestW || null, max_volume: bestVol || null };
}

type StoredRecord = {
  max_weight?: number | null;
  max_volume?: number | null;
  best_distance_meters?: number | null;
  best_duration_seconds?: number | null;
  best_pace_sec_per_km?: number | null;
  [key: string]: any;
};

const higher = (a?: number | null, b?: number | null) =>
  a == null ? b ?? null : b == null ? a : Math.max(a, b);
const lower = (a?: number | null, b?: number | null) =>
  a == null || a <= 0 ? (b != null && b > 0 ? b : null) : b == null || b <= 0 ? a : Math.min(a, b);

/**
 * Combine a record about to be saved with what the server already has,
 * keeping the better value per field. A PR worked out offline from an old
 * (or missing) cached copy must never lower one set on another device.
 */
export function bestOfRecords<T extends StoredRecord>(incoming: T, existing: StoredRecord | null | undefined): T {
  if (!existing) return incoming;
  return {
    ...incoming,
    max_weight: higher(incoming.max_weight, existing.max_weight),
    max_volume: higher(incoming.max_volume, existing.max_volume),
    best_distance_meters: higher(incoming.best_distance_meters, existing.best_distance_meters),
    best_duration_seconds: higher(incoming.best_duration_seconds, existing.best_duration_seconds),
    best_pace_sec_per_km: lower(incoming.best_pace_sec_per_km, existing.best_pace_sec_per_km),
  };
}

/**
 * Rebuild a strength record from history (finished workouts, completed sets
 * only): the heaviest weight and the biggest single-workout volume. Used
 * after a past workout is edited or deleted, so a typo like 2250 lb that was
 * saved as a PR can come back down.
 */
export function strengthRecordFromHistory(
  history: { session_id?: number | null; session_date?: string; sets: CurrentSet[] }[],
): { max_weight: number | null; max_volume: number | null } {
  let maxW = 0;
  const volumeBySession = new Map<string, number>();
  history.forEach((entry, i) => {
    const key = entry.session_id != null ? `s${entry.session_id}` : `i${i}`;
    for (const s of entry.sets) {
      if (s.completed === false) continue;
      if (s.weight != null && s.weight > maxW) maxW = s.weight;
      if (s.weight != null && s.reps != null) {
        volumeBySession.set(key, (volumeBySession.get(key) ?? 0) + s.weight * s.reps);
      }
    }
  });
  const maxVol = Math.max(0, ...volumeBySession.values());
  return { max_weight: maxW || null, max_volume: maxVol || null };
}

/**
 * When the rebuilt record was set: the first workout that reached its
 * heaviest weight, as an ISO timestamp at local noon on that day. Without
 * it, a record lowered by an edit or delete was dated today. Null when the
 * history has no weighted sets or no dates.
 */
export function strengthRecordDateFromHistory(
  history: { session_date?: string; sets: CurrentSet[] }[],
): string | null {
  let maxW = 0;
  let date: string | null = null;
  for (const entry of history) {
    for (const s of entry.sets) {
      if (s.completed === false || s.weight == null) continue;
      if (s.weight > maxW) { maxW = s.weight; date = entry.session_date ?? null; }
    }
  }
  if (!date) return null;
  const d = new Date(`${date.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Sets to mark with a live "PR" badge while logging (like Hevy's trophy):
 * for each exercise, the first completed set with the heaviest weight, if
 * that weight beats the stored record. Exercises with no earlier record are
 * skipped, so a first-ever session isn't covered in badges. Matches the
 * weight PRs that Finish will save.
 */
export function liveWeightPRSetIds<S extends CurrentSet & { session_set_id: number }>(
  exercises: Array<{ session_exercise_id: number; exercise_id: string; exercise_type?: string | null }>,
  exerciseSets: Record<number, S[]>,
  previousRecords: PreviousRecord[],
): Set<number> {
  const ids = new Set<number>();
  const prevMap = new Map(
    previousRecords.filter((r) => r.pr_type !== "cardio").map((r) => [r.exercise_id, r]),
  );
  const strength = exercises.filter((e) => e.exercise_type !== "cardio");
  for (const { exercise, sets } of groupSetsByExercise(strength, exerciseSets)) {
    const prevMax = prevMap.get(exercise.exercise_id)?.max_weight ?? 0;
    if (!(prevMax > 0)) continue;
    let best: S | null = null;
    for (const s of sets) {
      if (s.completed && s.weight != null && s.weight > prevMax && (!best || s.weight > best.weight!)) best = s;
    }
    if (best) ids.add(best.session_set_id);
  }
  return ids;
}

type HistorySet = CurrentSet & {
  distance_meters?: number | null;
  duration_seconds?: number | null;
  pace_sec_per_km?: number | null;
};

/**
 * Rebuild a cardio record from history (completed sets only): the longest
 * distance and duration and the fastest pace. A set with distance and time
 * but no stored pace still counts. Used after a past run is edited, so a
 * 50 km typo fixed to 5 km stops being "Longest 50 km".
 */
export function cardioRecordFromHistory(history: { sets: HistorySet[] }[]): {
  best_distance_meters: number | null;
  best_duration_seconds: number | null;
  best_pace_sec_per_km: number | null;
} {
  let dist = 0;
  let dur = 0;
  let pace: number | null = null;
  for (const entry of history) {
    for (const s of entry.sets) {
      if (s.completed === false) continue;
      if (s.distance_meters != null && s.distance_meters > dist) dist = s.distance_meters;
      if (s.duration_seconds != null && s.duration_seconds > dur) dur = s.duration_seconds;
      const p = s.pace_sec_per_km != null && s.pace_sec_per_km > 0
        ? s.pace_sec_per_km
        : s.distance_meters && s.duration_seconds ? s.duration_seconds / (s.distance_meters / 1000) : null;
      if (p != null && p > 0 && (pace === null || p < pace)) pace = p;
    }
  }
  return { best_distance_meters: dist || null, best_duration_seconds: dur || null, best_pace_sec_per_km: pace };
}

/**
 * When a rebuilt cardio record was set: the first workout that reached the
 * longest distance (or, with no distances, the longest time), at local noon
 * like the strength version. Without it a rebuilt run record was dated today
 * (local mode) and jumped to the top of Records.
 */
export function cardioRecordDateFromHistory(history: { session_date?: string; sets: HistorySet[] }[]): string | null {
  let best = 0;
  let date: string | null = null;
  const byDistance = history.some((e) => e.sets.some((s) => s.completed !== false && (s.distance_meters ?? 0) > 0));
  for (const entry of history) {
    for (const s of entry.sets) {
      if (s.completed === false) continue;
      const v = (byDistance ? s.distance_meters : s.duration_seconds) ?? 0;
      if (v > best) { best = v; date = entry.session_date ?? null; }
    }
  }
  if (!date) return null;
  const d = new Date(`${date.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

type StoredPR = StoredRecord & { exercise_id: string; pr_type?: string | null };

export type RecordWrite = {
  user_id: string;
  exercise_id: string;
  pr_type: "strength" | "cardio";
  max_weight: number | null;
  max_volume: number | null;
  best_distance_meters?: number | null;
  best_duration_seconds?: number | null;
  best_pace_sec_per_km?: number | null;
  achieved_at?: string;
};

/**
 * The record rows to write after an exercise's history changed: strength
 * (heaviest weight, best volume) and cardio (distance, duration, pace), each
 * only when it differs from what's stored. A type with nothing stored and
 * nothing in history is skipped, so a run never gets a strength row.
 */
export function rebuiltRecordWrites(
  userId: string,
  exerciseId: string,
  history: { session_id?: number | null; session_date?: string; sets: HistorySet[] }[],
  records: StoredPR[],
): RecordWrite[] {
  const writes: RecordWrite[] = [];
  const mine = records.filter((r) => r.exercise_id === exerciseId);

  const strength = mine.find((r) => (r.pr_type ?? "strength") === "strength");
  const s = strengthRecordFromHistory(history);
  const strengthEmpty = s.max_weight == null && s.max_volume == null;
  if (!(strengthEmpty && !strength) && !(strength && strength.max_weight === s.max_weight && strength.max_volume === s.max_volume)) {
    const achieved_at = strengthRecordDateFromHistory(history);
    writes.push({ user_id: userId, exercise_id: exerciseId, pr_type: "strength", ...s, ...(achieved_at ? { achieved_at } : {}) });
  }

  const cardio = mine.find((r) => r.pr_type === "cardio");
  const c = cardioRecordFromHistory(history);
  const cardioEmpty = c.best_distance_meters == null && c.best_duration_seconds == null && c.best_pace_sec_per_km == null;
  const same = (a: number | null | undefined, b: number | null) =>
    (a ?? null) === b || (a != null && b != null && Math.abs(a - b) < 0.01);
  const cardioSame = !!cardio
    && same(cardio.best_distance_meters, c.best_distance_meters)
    && same(cardio.best_duration_seconds, c.best_duration_seconds)
    && same(cardio.best_pace_sec_per_km, c.best_pace_sec_per_km);
  if (!(cardioEmpty && !cardio) && !cardioSame) {
    const achieved_at = cardioRecordDateFromHistory(history);
    writes.push({ user_id: userId, exercise_id: exerciseId, pr_type: "cardio", max_weight: null, max_volume: null, ...c, ...(achieved_at ? { achieved_at } : {}) });
  }
  return writes;
}
