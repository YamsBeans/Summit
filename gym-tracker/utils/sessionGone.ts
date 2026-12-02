import { isLocalId } from "@/backend/localDb";

/**
 * Whether a failed workout read means the workout really no longer exists
 * (discarded on another device, or removed from this one), rather than a
 * network or cache miss. Only then is it safe to drop the Resume bar: an
 * offline read of a real workout must not lose the way back to it.
 */
export function sessionIsGone(sessionId: number, error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  // Supabase .single() with no matching row.
  if (error.code === "PGRST116") return true;
  // The on-device store owns local workouts outright, so its miss is final.
  return isLocalId(sessionId) && error.message === "Session not found";
}
