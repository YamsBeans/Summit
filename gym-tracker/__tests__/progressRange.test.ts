import { availableRanges, pointsInRange, rangeChange, rangeStart } from "@/utils/progressPoints";

const today = new Date(2026, 11, 9); // Dec 9, 2026

describe("rangeStart", () => {
  it("goes back whole months", () => {
    expect(rangeStart("3M", today)).toBe("2026-09-09");
    expect(rangeStart("6M", today)).toBe("2026-06-09");
    expect(rangeStart("1Y", today)).toBe("2025-12-09");
    expect(rangeStart("All", today)).toBeNull();
  });
  it("clamps to the end of a shorter month", () => {
    expect(rangeStart("3M", new Date(2026, 4, 31))).toBe("2026-02-28");
  });
});

describe("pointsInRange / availableRanges", () => {
  const pts = [
    { date: "2025-10-01", value: 100 },
    { date: "2026-07-01", value: 150 },
    { date: "2026-10-01", value: 170 },
    { date: "2026-12-01", value: 180 },
  ];
  it("keeps points on or after the start", () => {
    expect(pointsInRange(pts, "3M", today).map((p) => p.value)).toEqual([170, 180]);
    expect(pointsInRange(pts, "6M", today).map((p) => p.value)).toEqual([150, 170, 180]);
    expect(pointsInRange(pts, "All", today)).toBe(pts);
  });
  it("offers only ranges that hide something", () => {
    expect(availableRanges(pts, today)).toEqual(["3M", "6M", "1Y", "All"]);
    expect(availableRanges(pts.slice(1), today)).toEqual(["3M", "All"]);
    expect(availableRanges(pts.slice(2), today)).toEqual(["All"]);
    expect(availableRanges([], today)).toEqual(["All"]);
  });
  it("measures change across the range", () => {
    expect(rangeChange(pts)).toBe(80);
    expect(rangeChange(pts.slice(0, 1))).toBeNull();
  });
});
