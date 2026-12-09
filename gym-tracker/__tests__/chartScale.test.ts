import { niceAxisMax } from "@/utils/chartScale";

describe("niceAxisMax", () => {
  it("gives whole-number steps for small values", () => {
    expect(niceAxisMax(0)).toBe(4);
    expect(niceAxisMax(1)).toBe(4);
    expect(niceAxisMax(3)).toBe(4);
    expect(niceAxisMax(5)).toBe(8);
  });

  it("rounds larger values up to a tidy max", () => {
    expect(niceAxisMax(87)).toBe(100);
    expect(niceAxisMax(100)).toBe(100);
    expect(niceAxisMax(101)).toBe(200);
    expect(niceAxisMax(12345)).toBe(20000);
    expect(niceAxisMax(9100)).toBe(10000);
  });

  it("never returns less than the input", () => {
    for (const v of [1, 7, 13, 42, 99, 250, 999, 1001, 31337]) {
      expect(niceAxisMax(v)).toBeGreaterThanOrEqual(v);
      expect(Number.isInteger(niceAxisMax(v) / 4)).toBe(true);
    }
  });
});

import { niceAxisRange } from "@/utils/chartScale";

describe("niceAxisRange", () => {
  it("zooms in on a narrow band far from zero", () => {
    const { offset, span } = niceAxisRange([185, 205]);
    expect(offset).toBeGreaterThan(100);
    expect(offset).toBeLessThanOrEqual(185);
    expect(offset + span).toBeGreaterThanOrEqual(205);
    expect(Number.isInteger(span / 4)).toBe(true);
  });

  it("keeps zero for wide ranges and empty data", () => {
    expect(niceAxisRange([20, 200]).offset).toBe(0);
    expect(niceAxisRange([]).offset).toBe(0);
    expect(niceAxisRange([0, 5]).offset).toBe(0);
  });

  it("always contains every value", () => {
    for (const vals of [[1, 1], [99, 101], [500, 510, 530], [1234, 1300], [45.5, 47.5], [10000, 10500]]) {
      const { offset, span } = niceAxisRange(vals);
      expect(offset).toBeLessThanOrEqual(Math.min(...vals));
      expect(offset + span).toBeGreaterThanOrEqual(Math.max(...vals));
    }
  });
});

import { alignedChartSpacing } from "@/utils/chartScale";

describe("alignedChartSpacing", () => {
  it("puts the scrolled-to-end window's left edge between labels", () => {
    // Geometry measured on web: label boxes start at
    // initialSpacing - spacing/2 + k*spacing; the scroll offset when
    // scrolled to the end is initialSpacing + n*spacing + end - visible.
    for (const visible of [200, 247, 281, 286, 300, 333, 371]) {
      for (const n of [3, 8, 11, 25]) {
        const initial = 20;
        const { spacing, endSpacing } = alignedChartSpacing(visible);
        const scrollLeft = initial + n * spacing + endSpacing - visible;
        const off = (((scrollLeft - (initial - spacing / 2)) % spacing) + spacing) % spacing;
        expect(Math.min(off, spacing - off)).toBeLessThan(1e-6);
        expect(spacing).toBeGreaterThan(40);
        expect(spacing).toBeLessThan(90);
      }
    }
  });

  it("falls back to the target spacing for nonsense input", () => {
    expect(alignedChartSpacing(NaN)).toEqual({ spacing: 60, endSpacing: 0 });
    expect(alignedChartSpacing(0, 50)).toEqual({ spacing: 50, endSpacing: 0 });
  });
});
