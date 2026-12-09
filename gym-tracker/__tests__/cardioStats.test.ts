import { computeCardioStats } from "@/utils/cardioStats";

describe("computeCardioStats", () => {
  const sessions = [{ session_id: 1 }, { session_id: 2 }, { session_id: 3 }];
  const exercisesBySession = {
    1: [{ session_exercise_id: 10, exercise_type: "cardio" }, { session_exercise_id: 11, exercise_type: "strength" }],
    2: [{ session_exercise_id: 20, exercise_type: "cardio" }],
    3: [{ session_exercise_id: 30, exercise_type: "cardio" }],
  };
  const setsByExercise = {
    10: [{ completed: true, distance_meters: 5000, duration_seconds: 1500, pace_sec_per_km: 300 }],
    11: [{ completed: true, distance_meters: null, duration_seconds: null }],
    20: [
      { completed: null, distance_meters: 8000, duration_seconds: 2560, pace_sec_per_km: null },
      { completed: false, distance_meters: 20000, duration_seconds: 100 },
    ],
    30: [{ completed: true, distance_meters: null, duration_seconds: null }],
  };

  it("totals done cardio sets and counts workouts that had any", () => {
    expect(computeCardioStats(sessions, exercisesBySession, setsByExercise)).toEqual({
      totalDistanceMeters: 13000,
      totalDurationSeconds: 4060,
      totalCardioSessions: 2,
      longestRunMeters: 8000,
      fastestPaceSecPerKm: 300,
    });
  });

  it("computes pace when it wasn't stored", () => {
    const s = computeCardioStats([{ session_id: 2 }], exercisesBySession, setsByExercise);
    expect(s.fastestPaceSecPerKm).toBe(320);
  });

  it("is empty with no cardio", () => {
    expect(computeCardioStats([], {}, {}).totalCardioSessions).toBe(0);
  });
});
