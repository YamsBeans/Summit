type Prev = { weight?: number | null; reps?: number | null } | null | undefined;

/**
 * Which of last time's numbers to copy into a set being ticked off: every
 * box left blank takes its placeholder (the PREVIOUS value), like Strong and
 * Hevy. Typing only a new weight and ticking used to save the set with no
 * reps (no volume, no PR), even though the reps box showed last time's 8.
 * Boxes the user typed in are left alone. Weights are the stored (lbs) value.
 */
export function blanksFromPrevious(weightText: string, repsText: string, prev: Prev): { weight?: number; reps?: number } {
  const out: { weight?: number; reps?: number } = {};
  if (!prev) return out;
  if (weightText.trim() === "" && prev.weight != null) out.weight = prev.weight;
  if (repsText.trim() === "" && prev.reps != null) out.reps = prev.reps;
  return out;
}
