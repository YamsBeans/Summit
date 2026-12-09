import { beginPendingSave, endPendingSave, withPendingSaves, type PendingSaves } from "@/utils/pendingSaves";

describe("pendingSaves", () => {
  const rows = [
    { session_set_id: 1, completed: false, weight: 100 },
    { session_set_id: 2, completed: false, weight: 100 },
  ];

  it("lays unsaved changes over a re-read", () => {
    const p: PendingSaves = new Map();
    beginPendingSave(p, 1, { completed: true });
    expect(withPendingSaves(rows, p)[0]).toEqual({ session_set_id: 1, completed: true, weight: 100 });
    expect(withPendingSaves(rows, p)[1]).toBe(rows[1]);
  });

  it("merges overlapping saves and keeps them until the last settles", () => {
    const p: PendingSaves = new Map();
    beginPendingSave(p, 1, { weight: 120 });
    beginPendingSave(p, 1, { completed: true });
    endPendingSave(p, 1, false);
    expect(withPendingSaves(rows, p)[0]).toMatchObject({ weight: 120, completed: true });
    endPendingSave(p, 1, false);
    expect(p.size).toBe(0);
  });

  it("drops the overlay when a save fails", () => {
    const p: PendingSaves = new Map();
    beginPendingSave(p, 1, { weight: 120 });
    beginPendingSave(p, 1, { completed: true });
    endPendingSave(p, 1, true);
    expect(withPendingSaves(rows, p)).toBe(rows);
  });
});
