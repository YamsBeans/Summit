type Session = { session_id: number; session_date: string; start_time?: string | null };
type Exercise = { session_exercise_id: number; exercise_id: string; exercise_type?: string | null };
type SetRow = { weight: number | null; reps?: number | null; completed?: boolean | null };

/**
 * How many exercises in each workout beat their heaviest weight or their
 * best single-workout volume from every earlier workout, for the trophy on
 * history cards (like Hevy's feed). Strength exercises only: the same
 * weight/volume rule as Workout Complete, which also announces volume PRs
 * (the card used to count weight only, so a "1 new PR · Volume" workout
 * showed no trophy). Cardio PRs aren't counted here yet. Works
 * from history alone, so editing or deleting an old workout updates it. An
 * exercise's first workout sets the baseline and isn't counted, matching
 * Workout Complete and the live trophy.
 */
export function prCountsBySession(
  sessions: Session[],
  exercisesBySession: Record<number, Exercise[] | undefined>,
  setsByExercise: Record<number, SetRow[] | undefined>,
): Record<number, number> {
  const ordered = [...sessions].sort((a, b) =>
    a.session_date !== b.session_date ? (a.session_date < b.session_date ? -1 : 1)
    : (a.start_time ?? "") !== (b.start_time ?? "") ? ((a.start_time ?? "") < (b.start_time ?? "") ? -1 : 1)
    : a.session_id - b.session_id);
  const best = new Map<string, { weight: number; volume: number }>();
  const out: Record<number, number> = {};
  for (const s of ordered) {
    // The same exercise twice in one workout is judged once, on all its sets.
    const top = new Map<string, { weight: number; volume: number }>();
    for (const ex of exercisesBySession[s.session_id] ?? []) {
      if (ex.exercise_type === "cardio" || ex.exercise_type === "stretching") continue;
      for (const set of setsByExercise[ex.session_exercise_id] ?? []) {
        if (set.completed === false || set.weight == null || !(set.weight > 0)) continue;
        const t = top.get(ex.exercise_id) ?? { weight: 0, volume: 0 };
        top.set(ex.exercise_id, {
          weight: Math.max(t.weight, set.weight),
          volume: t.volume + (set.reps != null && set.reps > 0 ? set.weight * set.reps : 0),
        });
      }
    }
    let count = 0;
    for (const [id, t] of top) {
      const prev = best.get(id);
      if (prev != null && (t.weight > prev.weight || t.volume > prev.volume)) count++;
      best.set(id, prev == null ? t : { weight: Math.max(prev.weight, t.weight), volume: Math.max(prev.volume, t.volume) });
    }
    out[s.session_id] = count;
  }
  return out;
}
