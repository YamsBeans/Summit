/**
 * Set changes the logger has shown but the server may not have yet.
 *
 * Writes wait their turn in the outbox, but a re-read of an exercise's sets
 * (after Add Set or Warm-up Sets) doesn't. Without this, a set ticked just
 * before the re-read came back unticked on screen, and Finish then left it
 * out of the summary and PRs.
 */
export type PendingSaves = Map<number, { updates: Record<string, any>; count: number }>;

export function beginPendingSave(pending: PendingSaves, setId: number, updates: Record<string, any>): void {
  const cur = pending.get(setId);
  pending.set(setId, { updates: { ...cur?.updates, ...updates }, count: (cur?.count ?? 0) + 1 });
}

/** Call when a save settles. A failed save drops the set's overlay so a re-read shows what's stored. */
export function endPendingSave(pending: PendingSaves, setId: number, failed: boolean): void {
  const cur = pending.get(setId);
  if (!cur) return;
  if (failed || cur.count <= 1) pending.delete(setId);
  else cur.count -= 1;
}

/** Fresh rows from the server, with changes still being saved laid over them. */
export function withPendingSaves<T extends { session_set_id: number }>(rows: T[], pending: PendingSaves): T[] {
  if (pending.size === 0) return rows;
  return rows.map((r) => {
    const p = pending.get(r.session_set_id);
    return p ? { ...r, ...p.updates } : r;
  });
}
