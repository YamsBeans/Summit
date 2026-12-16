jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
}));

import { buildWorkoutCsv, csvField, exportFileName } from "@/utils/csvExport";

describe("csvField", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvField("Bench, paused")).toBe('"Bench, paused"');
    expect(csvField('Said "easy"')).toBe('"Said ""easy"""');
    expect(csvField("line1\nline2")).toBe('"line1\nline2"');
    expect(csvField(null)).toBe("");
    expect(csvField(0)).toBe("0");
  });

  it("defuses text a spreadsheet would run as a formula, but not negative numbers", () => {
    expect(csvField("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvField("+1 rep")).toBe("'+1 rep");
    expect(csvField(-5)).toBe("-5");
  });
});

describe("buildWorkoutCsv", () => {
  const sessions = [
    { session_id: 2, session_name: "Pull", session_date: "2026-11-04", start_time: "18:00:00", end_time: "19:05:30", notes: null },
    { session_id: 1, session_name: "Push", session_date: "2026-11-02", start_time: "07:30:00", end_time: "08:20:00", notes: "Felt good, slept 8h" },
  ];
  const exercises = [
    { session_exercise_id: 11, session_id: 1, exercise_name: "Barbell Bench Press", exercise_order: 1, notes: null },
    { session_exercise_id: 12, session_id: 1, exercise_name: "Treadmill Run", exercise_order: 2, exercise_type: "cardio", notes: null },
    { session_exercise_id: 21, session_id: 2, exercise_name: "Pull-up", exercise_order: 1, notes: "Belt on" },
  ];
  const sets = [
    { session_exercise_id: 11, set_number: 2, weight: 225, reps: 5, completed: true, effort_level: 8 },
    { session_exercise_id: 11, set_number: 1, weight: 135, reps: 8, is_warmup: true, completed: true },
    { session_exercise_id: 11, set_number: 3, weight: 225, reps: null, completed: false },
    { session_exercise_id: 12, set_number: 1, distance_meters: 5000, duration_seconds: 1500, completed: null },
    { session_exercise_id: 21, set_number: 1, weight: null, reps: 10, completed: true },
  ];

  it("writes one row per done set, oldest workout first, in exercise and set order", () => {
    const { csv, rows } = buildWorkoutCsv({ sessions, exercises, sets, unit: "lbs", distanceUnit: "km" });
    const lines = csv.trimEnd().split("\r\n");
    expect(rows).toBe(4);
    expect(lines[0]).toBe("Date,Workout Name,Workout Duration (min),Exercise Name,Set Order,Set Type,Weight (lbs),Reps,RPE,Distance (km),Time (s),Exercise Notes,Workout Notes");
    expect(lines[1]).toBe('2026-11-02 07:30:00,Push,50,Barbell Bench Press,1,Warm-up,135,8,,,,,"Felt good, slept 8h"');
    expect(lines[2]).toBe('2026-11-02 07:30:00,Push,50,Barbell Bench Press,2,Working,225,5,8,,,,"Felt good, slept 8h"');
    expect(lines[3]).toBe('2026-11-02 07:30:00,Push,50,Treadmill Run,1,Working,,,,5,1500,,"Felt good, slept 8h"');
    expect(lines[4]).toBe("2026-11-04 18:00:00,Pull,65,Pull-up,1,Working,,10,,,,Belt on,");
  });

  it("converts to kg and miles when those are the user's units", () => {
    const { csv } = buildWorkoutCsv({ sessions, exercises, sets, unit: "kg", distanceUnit: "mi" });
    expect(csv).toContain("Weight (kg)");
    expect(csv).toContain(",Working,102.1,5,8,");
    expect(csv).toContain(",Treadmill Run,1,Working,,,,3.107,1500,");
  });

  it("is just the header with no workouts", () => {
    const { csv, rows } = buildWorkoutCsv({ sessions: [], exercises: [], sets: [], unit: "lbs", distanceUnit: "km" });
    expect(rows).toBe(0);
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(1);
  });
});

it("names the file after the day", () => {
  expect(exportFileName(new Date(2026, 11, 6))).toBe("summit-workouts-2026-12-06.csv");
});
