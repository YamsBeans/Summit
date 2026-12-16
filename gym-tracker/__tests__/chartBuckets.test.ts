import { activityBuckets, bucketKeyFor, showsLabel } from "@/utils/chartBuckets";

const today = new Date(2026, 11, 9); // Wed Dec 9, 2026

describe("activityBuckets", () => {
  it("3M: 13 weeks ending with this week's Sunday", () => {
    const b = activityBuckets("3M", today);
    expect(b).toHaveLength(13);
    expect(b[12].key).toBe("2026-12-06");
    expect(b[0].key).toBe("2026-09-13");
    expect(b[12].title).toBe("week of Dec 6");
  });
  it("6M: 26 weeks", () => {
    expect(activityBuckets("6M", today)).toHaveLength(26);
  });
  it("1Y: 12 months ending this month", () => {
    const b = activityBuckets("1Y", today);
    expect(b).toHaveLength(12);
    expect(b[0].key).toBe("2026-01-01");
    expect(b[11].key).toBe("2026-12-01");
    expect(b[11].label).toBe("Dec");
    expect(b[11].title).toBe("December 2026");
  });
});

describe("bucketKeyFor", () => {
  it("maps a date to its week's Sunday or its month", () => {
    expect(bucketKeyFor("2026-12-09", "3M")).toBe("2026-12-06");
    expect(bucketKeyFor("2026-12-06", "6M")).toBe("2026-12-06");
    expect(bucketKeyFor("2026-03-31", "1Y")).toBe("2026-03-01");
  });
});

describe("showsLabel", () => {
  it("always labels the newest bar", () => {
    expect(showsLabel("3M", 12, 13)).toBe(true);
    expect(showsLabel("3M", 11, 13)).toBe(false);
    expect(showsLabel("3M", 9, 13)).toBe(true);
    expect(showsLabel("1Y", 11, 12)).toBe(true);
    expect(showsLabel("1Y", 8, 12)).toBe(true);
  });
});
