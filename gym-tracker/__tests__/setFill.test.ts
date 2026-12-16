import { blanksFromPrevious } from "@/utils/setFill";

describe("blanksFromPrevious", () => {
  const prev = { weight: 135, reps: 8 };

  it("fills both boxes when nothing was typed", () => {
    expect(blanksFromPrevious("", "", prev)).toEqual({ weight: 135, reps: 8 });
  });

  it("fills only the reps when a new weight was typed", () => {
    expect(blanksFromPrevious("140", "", prev)).toEqual({ reps: 8 });
  });

  it("fills only the weight when reps were typed", () => {
    expect(blanksFromPrevious("", " 6 ", prev)).toEqual({ weight: 135 });
  });

  it("leaves typed values alone", () => {
    expect(blanksFromPrevious("140", "6", prev)).toEqual({});
  });

  it("does nothing without a previous set or for missing previous values", () => {
    expect(blanksFromPrevious("", "", null)).toEqual({});
    expect(blanksFromPrevious("", "", { weight: null, reps: 12 })).toEqual({ reps: 12 });
  });
});
