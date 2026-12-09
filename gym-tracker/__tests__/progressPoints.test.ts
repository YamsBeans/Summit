import { progressPoints } from "@/utils/progressPoints";

const day = (session_date: string, sets: [number | null, number | null, boolean?][]) => ({
  session_date,
  sets: sets.map(([weight, reps, is_warmup]) => ({ weight, reps, is_warmup: !!is_warmup })),
});

describe("progressPoints", () => {
  const history = [
    day("2026-11-01", [[95, 10, true], [185, 5], [185, 6], [155, 8]]),
    day("2026-11-08", [[45, 10, true], [200, 3], [170, 10]]),
    day("2026-11-15", [[null, 12]]),
  ];

  it("weight: the heaviest set, more reps winning a tie", () => {
    const pts = progressPoints(history, "weight");
    expect(pts.map((p) => [p.date, p.value, p.set])).toEqual([
      ["2026-11-01", 185, { weight: 185, reps: 6 }],
      ["2026-11-08", 200, { weight: 200, reps: 3 }],
    ]);
  });

  it("e1rm: the working set with the best estimate, warm-ups ignored", () => {
    const pts = progressPoints(history, "e1rm");
    // 185×6 = 222; 170×10 = 226.7 beats 200×3 = 220.
    expect(pts[0].set).toEqual({ weight: 185, reps: 6 });
    expect(pts[0].value).toBeCloseTo(222, 1);
    expect(pts[1].set).toEqual({ weight: 170, reps: 10 });
  });

  it("volume: weight × reps, with set and rep counts over the same sets", () => {
    const pts = progressPoints(history, "volume");
    expect(pts[0]).toMatchObject({ value: 950 + 925 + 1110 + 1240, sets: 4, reps: 29, set: null });
    expect(pts).toHaveLength(2);
  });

  it("skips workouts with nothing to chart", () => {
    expect(progressPoints([day("2026-11-15", [[null, 12]])], "weight")).toEqual([]);
    expect(progressPoints([], "volume")).toEqual([]);
  });
});
