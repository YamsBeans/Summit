import {
  cardioSetUpdates,
  distanceInputText,
  parseDistanceToMeters,
  resolveDistanceMeters,
} from "@/utils/cardioUtils";

describe("parseDistanceToMeters", () => {
  it("accepts a comma decimal separator", () => {
    expect(parseDistanceToMeters("5,2", "km")).toBeCloseTo(5200);
  });
  it("rejects negatives, junk and blanks", () => {
    expect(parseDistanceToMeters("-1", "km")).toBeNull();
    expect(parseDistanceToMeters("5abc", "km")).toBeNull();
    expect(parseDistanceToMeters("  ", "km")).toBeNull();
  });
});

describe("resolveDistanceMeters", () => {
  it("keeps stored meters when the shown text is unchanged", () => {
    expect(distanceInputText(5000, "mi")).toBe("3.11");
    expect(resolveDistanceMeters("3.11", 5000, "mi")).toBe(5000);
  });
  it("parses edited text and treats 0 as no distance", () => {
    expect(resolveDistanceMeters("3.2", 5000, "mi")).toBeCloseTo(5149.9, 0);
    expect(resolveDistanceMeters("0", 5000, "km")).toBeNull();
    expect(resolveDistanceMeters("", null, "km")).toBeNull();
  });
});

describe("cardioSetUpdates", () => {
  const prev = { distance_meters: 5000, duration_seconds: 1500 };
  it("fills each blank box from last time on its own", () => {
    // Only the time typed (25:00 → "2500" digits = 25:00)
    const u = cardioSetUpdates("", "2400", {}, "km", prev);
    expect(u.distance_meters).toBe(5000);
    expect(u.duration_seconds).toBe(24 * 60);
    expect(u.pace_sec_per_km).toBeCloseTo(288);
  });
  it("fills both when both are blank", () => {
    expect(cardioSetUpdates("", "", {}, "km", prev)).toEqual({
      distance_meters: 5000, duration_seconds: 1500, pace_sec_per_km: 300,
    });
  });
  it("doesn't fill without a previous set", () => {
    expect(cardioSetUpdates("", "", {}, "km")).toEqual({
      distance_meters: null, duration_seconds: null, pace_sec_per_km: null,
    });
  });
  it("keeps stored meters through a mi round trip", () => {
    const u = cardioSetUpdates("3.11", "2500", { distance_meters: 5000 }, "mi");
    expect(u.distance_meters).toBe(5000);
  });
});
