// Workout history as a CSV file (one row per set), like Strong's and Hevy's
// "Export data". Weights are written in the user's unit, distances in their
// distance unit, and only sets that were done are included, matching what
// history and records count.

import { lbsToUnit, type UnitSystem } from "@/utils/units";
import { sessionDurationMins } from "@/utils/duration";

type Session = {
  session_id: number;
  session_name?: string | null;
  session_date: string;
  start_time?: string | null;
  end_time?: string | null;
  notes?: string | null;
};
type SessionExercise = {
  session_exercise_id: number;
  session_id: number;
  exercise_name: string;
  exercise_order?: number | null;
  exercise_type?: string | null;
  notes?: string | null;
};
type SessionSet = {
  session_exercise_id: number;
  set_number: number;
  weight?: number | null;
  reps?: number | null;
  is_warmup?: boolean | null;
  completed?: boolean | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  effort_level?: number | null;
};

/**
 * One CSV field. Quotes anything with a comma, quote or line break, and
 * defuses text that a spreadsheet would run as a formula (a workout called
 * "=HYPERLINK(...)"), since names and notes are free text.
 */
export function csvField(value: string | number | null | undefined): string {
  if (value == null) return "";
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function round(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

export function buildWorkoutCsv(opts: {
  sessions: Session[];
  exercises: SessionExercise[];
  sets: SessionSet[];
  unit: UnitSystem;
  distanceUnit: "km" | "mi";
}): { csv: string; rows: number } {
  const { sessions, exercises, sets, unit, distanceUnit } = opts;
  const header = [
    "Date", "Workout Name", "Workout Duration (min)", "Exercise Name", "Set Order", "Set Type",
    `Weight (${unit})`, "Reps", "RPE", `Distance (${distanceUnit})`, "Time (s)", "Exercise Notes", "Workout Notes",
  ];
  const exBySession = new Map<number, SessionExercise[]>();
  for (const e of exercises) {
    const list = exBySession.get(e.session_id);
    if (list) list.push(e); else exBySession.set(e.session_id, [e]);
  }
  const setsByEx = new Map<number, SessionSet[]>();
  for (const s of sets) {
    const list = setsByEx.get(s.session_exercise_id);
    if (list) list.push(s); else setsByEx.set(s.session_exercise_id, [s]);
  }

  // Oldest first, like a log.
  const ordered = [...sessions].sort((a, b) =>
    `${a.session_date} ${a.start_time ?? ""}`.localeCompare(`${b.session_date} ${b.start_time ?? ""}`)
    || a.session_id - b.session_id);

  const lines = [header.map(csvField).join(",")];
  let rows = 0;
  for (const session of ordered) {
    const date = session.session_date.slice(0, 10);
    const time = session.start_time && !session.start_time.includes("T") ? session.start_time.slice(0, 8) : "";
    const when = time ? `${date} ${time}` : date;
    const mins = sessionDurationMins(date, session.start_time, session.end_time);
    const exs = [...(exBySession.get(session.session_id) ?? [])]
      .sort((a, b) => (a.exercise_order ?? 0) - (b.exercise_order ?? 0));
    for (const ex of exs) {
      const done = (setsByEx.get(ex.session_exercise_id) ?? [])
        .filter((s) => s.completed !== false)
        .sort((a, b) => a.set_number - b.set_number);
      for (const s of done) {
        const weight = s.weight != null ? lbsToUnit(s.weight, unit) : null;
        const distance = s.distance_meters != null && s.distance_meters > 0
          ? round(s.distance_meters / (distanceUnit === "mi" ? 1609.344 : 1000), 3)
          : null;
        lines.push([
          when,
          session.session_name ?? "",
          mins,
          ex.exercise_name,
          s.set_number,
          s.is_warmup ? "Warm-up" : "Working",
          weight,
          s.reps ?? null,
          s.effort_level ?? null,
          distance,
          s.duration_seconds ?? null,
          ex.notes ?? "",
          session.notes ?? "",
        ].map(csvField).join(","));
        rows++;
      }
    }
  }
  // CRLF, the CSV standard, which Excel and Numbers both read.
  return { csv: lines.join("\r\n") + "\r\n", rows };
}

/** summit-workouts-2026-12-16.csv */
export function exportFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `summit-workouts-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}
