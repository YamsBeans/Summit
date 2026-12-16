import { cardioRecordFromHistory, rebuiltRecordWrites } from "@/utils/prDetection";

const run = (distance_meters: number | null, duration_seconds: number | null, extra: object = {}) =>
  ({ weight: null, reps: null, completed: true, distance_meters, duration_seconds, ...extra });

describe("cardioRecordFromHistory", () => {
  it("takes the longest distance and time and the fastest pace, skipping unticked sets", () => {
    const rec = cardioRecordFromHistory([
      { sets: [run(5000, 1500, { pace_sec_per_km: 300 })] },
      { sets: [run(10000, 3300, { pace_sec_per_km: 330 }), run(50000, 100, { completed: false })] },
    ]);
    expect(rec).toEqual({ best_distance_meters: 10000, best_duration_seconds: 3300, best_pace_sec_per_km: 300 });
  });

  it("works out pace when none is stored", () => {
    expect(cardioRecordFromHistory([{ sets: [run(2000, 500)] }]).best_pace_sec_per_km).toBe(250);
  });

  it("is empty with no cardio sets", () => {
    expect(cardioRecordFromHistory([{ sets: [{ weight: 100, reps: 5, completed: true }] }]))
      .toEqual({ best_distance_meters: null, best_duration_seconds: null, best_pace_sec_per_km: null });
  });
});

describe("rebuiltRecordWrites", () => {
  it("lowers a cardio record after a 50 km typo is fixed to 5 km", () => {
    const writes = rebuiltRecordWrites("u1", "run", [{ session_id: 1, session_date: "2026-11-02", sets: [run(5000, 1500, { pace_sec_per_km: 300 })] }], [
      { exercise_id: "run", pr_type: "cardio", max_weight: null, max_volume: null, best_distance_meters: 50000, best_duration_seconds: 1500, best_pace_sec_per_km: 30 },
    ]);
    expect(writes).toEqual([{
      user_id: "u1", exercise_id: "run", pr_type: "cardio", max_weight: null, max_volume: null,
      best_distance_meters: 5000, best_duration_seconds: 1500, best_pace_sec_per_km: 300,
      achieved_at: new Date("2026-11-02T12:00:00").toISOString(),
    }]);
  });

  it("writes nothing when the stored cardio record already matches (float4 rounding allowed)", () => {
    expect(rebuiltRecordWrites("u1", "run", [{ sets: [run(5000, 1500, { pace_sec_per_km: 300.004 })] }], [
      { exercise_id: "run", pr_type: "cardio", best_distance_meters: 5000, best_duration_seconds: 1500, best_pace_sec_per_km: 300 },
    ])).toEqual([]);
  });

  it("never gives a run a strength row or a lift a cardio row", () => {
    expect(rebuiltRecordWrites("u1", "run", [{ sets: [run(5000, 1500)] }], [])).toEqual([
      expect.objectContaining({ pr_type: "cardio" }),
    ]);
    expect(rebuiltRecordWrites("u1", "bench", [{ session_id: 1, session_date: "2026-11-02", sets: [{ weight: 225, reps: 5, completed: true }] }], []))
      .toEqual([expect.objectContaining({ pr_type: "strength", max_weight: 225, max_volume: 1125 })]);
  });

  it("only looks at this exercise's stored rows", () => {
    const writes = rebuiltRecordWrites("u1", "bench", [{ session_id: 1, sets: [{ weight: 225, reps: 5, completed: true }] }], [
      { exercise_id: "squat", pr_type: "strength", max_weight: 225, max_volume: 1125 },
      { exercise_id: "bench", max_weight: 225, max_volume: 1125 },
    ]);
    expect(writes).toEqual([]);
  });
});

it("dates a rebuilt cardio record from the run that set the distance", () => {
  const { cardioRecordDateFromHistory } = jest.requireActual("@/utils/prDetection");
  expect(cardioRecordDateFromHistory([
    { session_date: "2026-11-01", sets: [run(5000, 1500)] },
    { session_date: "2026-11-08", sets: [run(8000, 2400)] },
    { session_date: "2026-11-15", sets: [run(8000, 2300)] },
  ])).toBe(new Date("2026-11-08T12:00:00").toISOString());
  expect(cardioRecordDateFromHistory([{ session_date: "2026-11-01", sets: [run(null, 600)] }]))
    .toBe(new Date("2026-11-01T12:00:00").toISOString());
});
